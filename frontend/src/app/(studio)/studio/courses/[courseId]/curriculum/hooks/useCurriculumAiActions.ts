"use client";

import type { Course, LearningItem, Lesson, WeekModule } from "@/gen/catalog/v1/catalog_pb";
import { CatalogService, CourseStatus, ItemType } from "@/gen/catalog/v1/catalog_pb";
import { AssessmentService, type QuizMatrix } from "@/gen/assessment/v1/assessment_pb";
import {
  assertSameTitle,
  buildContentPlan,
  buildLearningItemDraft,
  parseOrderedIds,
  runBatch,
  type LearningItemDraft,
  type LearningItemTypeName,
  type PageActionItem,
  type QuestionBankSummary,
} from "@/lib/ai/course_authoring";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { usePageOutline } from "@/lib/ai_page_outline";
import { getRpcClient } from "@/lib/connect_client";
import { mapConnectError } from "@/lib/connect_error_mapper";
import type { LearningItemPayload, UpdateItemPayload, useCourseBuilder } from "./useCourseBuilder";

type ContentEntity =
  | { kind: "week"; id: string; week: WeekModule }
  | { kind: "lesson"; id: string; week: WeekModule; lesson: Lesson }
  | { kind: "item"; id: string; week: WeekModule; lesson: Lesson; item: LearningItem };

const ITEM_DATA_HINT =
  "VIDEO: minutes, videoUrl (chỉ khi người dùng cung cấp link). READING: minutes, readingMarkdown. " +
  "PRACTICE_QUIZ|GRADED_QUIZ: minutes, bankId (id bộ câu hỏi trong pageOutline), easyCount, mediumCount, hardCount, timeLimit, passingThreshold, maxAttempts. " +
  'AUTO_GRADED_LAB: minutes, readingMarkdown (đề bài), starterCode (Python), testCasesJson ([{"input","expected"}], tối thiểu 3). ' +
  'PEER_REVIEW: minutes, readingMarkdown (đề bài), rubricJson ([{"title","max_score","description"}]).';

const CREATE_HINT =
  "Tạo nhiều mục trong MỘT lần duyệt. items: [{ id: mã tạm duy nhất, title, subtitle, data: [{key, value}] }]. " +
  "Tuần: kind=week, summary; title KHÔNG kèm 'Tuần 1:' vì giao diện tự đánh số tuần. Bài học: kind=lesson, parent (mã tạm của tuần hoặc id tuần có sẵn), minutes. " +
  `Học liệu: kind=item, parent (mã tạm của bài học hoặc id bài có sẵn), type, và ${ITEM_DATA_HINT}`;

const UPDATE_HINT =
  "items: [{ id: id thật trong pageOutline, title: tên mới (hoặc giữ tên cũ), data: chỉ gồm khóa cần đổi }]. " +
  `Tuần: summary. Bài học: minutes. Học liệu: ${ITEM_DATA_HINT}`;

const DELETE_HINT =
  "items: [{ id: id thật trong pageOutline, title: đúng tên hiện tại }]. Xóa tuần hoặc bài học sẽ xóa cả nội dung bên trong.";

const REORDER_HINT =
  "items: TẤT CẢ mục cùng cấp theo thứ tự mới [{ id, title }]: mọi tuần của khóa, hoặc mọi bài của một tuần, hoặc mọi học liệu của một bài.";

function collectEntities(course: Course | null): Map<string, ContentEntity> {
  const map = new Map<string, ContentEntity>();
  for (const week of course?.weekModules ?? []) {
    map.set(week.id, { kind: "week", id: week.id, week });
    for (const lesson of week.lessons) {
      map.set(lesson.id, { kind: "lesson", id: lesson.id, week, lesson });
      for (const item of lesson.items) {
        map.set(item.id, { kind: "item", id: item.id, week, lesson, item });
      }
    }
  }
  return map;
}

function getEntityTitle(entity: ContentEntity): string {
  if (entity.kind === "week") return entity.week.title;
  return entity.kind === "lesson" ? entity.lesson.title : entity.item.title;
}

function describeItem(item: LearningItem): string {
  const details = [ItemType[item.type], `${item.estimatedMinutes} phút`];
  if (item.type === ItemType.VIDEO) details.push(item.videoUrl ? "có video" : "chưa có video");
  if (item.type === ItemType.READING) {
    details.push(
      item.readingMarkdown ? `${item.readingMarkdown.length} ký tự` : "chưa có nội dung",
    );
  }
  return details.join(", ");
}

function buildOutline(course: Course | null, banks: QuestionBankSummary[]): string[] {
  if (!course) return [];
  const lines = [
    `Khóa học "${course.title}" [id: ${course.id}] — ${CourseStatus[course.status]}`,
    ...course.weekModules.flatMap((week) => [
      `- Tuần "${week.title}" [id: ${week.id}]`,
      ...week.lessons.flatMap((lesson) => [
        `  - Bài học "${lesson.title}" [id: ${lesson.id}]`,
        ...lesson.items.map(
          (item) => `    - Học liệu "${item.title}" [id: ${item.id}] (${describeItem(item)})`,
        ),
      ]),
    ]),
    "Bộ câu hỏi dùng được cho bài kiểm tra:",
  ];
  if (banks.length === 0) lines.push("- (chưa có bộ nào)");
  for (const { id, title, counts } of banks) {
    lines.push(
      `- "${title}" [bankId: ${id}] — EASY ${counts.EASY}, MEDIUM ${counts.MEDIUM}, HARD ${counts.HARD}`,
    );
  }
  return lines;
}

function toPayload(draft: LearningItemDraft, lessonId: string): LearningItemPayload {
  return { ...draft, type: ItemType[draft.type], lessonId };
}

/** Rebuilds the AI draft shape from the stored item so unspecified fields are preserved. */
function toDraft(payload: LearningItemPayload): LearningItemDraft {
  const count = (value: number | string | undefined) =>
    value === undefined || value === "" ? undefined : Number(value);
  return {
    title: payload.title,
    type: ItemType[payload.type] as LearningItemTypeName,
    estimatedMinutes: payload.estimatedMinutes,
    videoUrl: payload.videoUrl,
    readingMarkdown: payload.readingMarkdown,
    starterCode: payload.starterCode,
    testCasesJson: payload.testCasesJson,
    language: payload.language,
    rubricCriteriaJson: payload.rubricCriteriaJson,
    quizBankId: payload.quizBankId,
    quizEasyCount: count(payload.quizEasyCount),
    quizMediumCount: count(payload.quizMediumCount),
    quizHardCount: count(payload.quizHardCount),
    quizTimeLimit: count(payload.quizTimeLimit),
    quizPassingThreshold: count(payload.quizPassingThreshold),
    quizMaxAttempts: count(payload.quizMaxAttempts),
  };
}

async function withReadableError<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw new Error(mapConnectError(err, "Thao tác thất bại."));
  }
}

/** Registers every curriculum authoring action the assistant can propose on this page. */
export function useCurriculumAiActions({
  courseId,
  builder,
  canEdit,
  isPublished,
  toEditPayload,
  onRevisionsChanged,
}: {
  courseId: string;
  builder: ReturnType<typeof useCourseBuilder>;
  canEdit: boolean;
  isPublished: boolean;
  toEditPayload: (item: LearningItem, matrix: QuizMatrix | null) => UpdateItemPayload;
  onRevisionsChanged: () => Promise<unknown>;
}) {
  const { course } = builder;
  const canUpdate = Boolean(course && canEdit && !builder.saving);
  const canRestructure = canUpdate && !isPublished;

  const banks: QuestionBankSummary[] = builder.questionBanks.map((bank) => {
    const countOf = (level: string) => bank.questions.filter((q) => q.difficulty === level).length;
    return {
      id: bank.id,
      title: bank.title,
      counts: { EASY: countOf("EASY"), MEDIUM: countOf("MEDIUM"), HARD: countOf("HARD") },
    };
  });

  usePageOutline(() => buildOutline(course, banks));

  const resolveEntities = (items: PageActionItem[]): ContentEntity[] => {
    if (items.length === 0) throw new Error("Chưa có mục nào được chọn.");
    const entities = collectEntities(course);
    return items.map(({ id, title }) => {
      const entity = entities.get(id);
      if (!entity) throw new Error(`Không tìm thấy "${title}" [${id}] trong khóa học.`);
      return entity;
    });
  };

  const runAndRefresh = async (work: () => Promise<string>): Promise<string> => {
    builder.setSaving(true);
    try {
      return await work();
    } finally {
      await builder.refreshAfterMutation().catch(() => undefined);
      builder.setSaving(false);
    }
  };

  usePageAction({
    id: "create-course-content",
    label: "Tạo tuần, bài học và học liệu trong giáo trình",
    policy: "confirm",
    risk: "write",
    paramsHint: CREATE_HINT,
    enabled: canRestructure,
    run: async (value) => {
      const { items } = parsePageActionPayload(value);
      const entities = [...collectEntities(course).values()];
      const idsOf = (kind: ContentEntity["kind"]) =>
        new Set(entities.filter((e) => e.kind === kind).map((e) => e.id));
      const plan = buildContentPlan(
        items,
        { weekIds: idsOf("week"), lessonIds: idsOf("lesson") },
        banks,
      );

      const plannedRefs = new Set(plan.map((step) => step.ref));
      const createdIds = new Map<string, string>();
      const resolveParent = (ref: string) => {
        const id = plannedRefs.has(ref) ? createdIds.get(ref) : ref;
        if (!id) throw new Error("Mục cha chưa tạo được nên bỏ qua.");
        return id;
      };
      const client = getRpcClient(CatalogService);

      return runAndRefresh(() =>
        runBatch(
          plan,
          (step) => (step.kind === "item" ? step.draft.title : step.title),
          (step) =>
            withReadableError(async () => {
              if (step.kind === "week") {
                const { title, summary } = step;
                const res = await client.createWeekModule({ courseId, title, summary });
                if (res.weekModule) createdIds.set(step.ref, res.weekModule.id);
              } else if (step.kind === "lesson") {
                const res = await client.createLesson({
                  courseId,
                  weekModuleId: resolveParent(step.parentRef),
                  title: step.title,
                  estimatedMinutes: step.estimatedMinutes,
                });
                if (res.lesson) createdIds.set(step.ref, res.lesson.id);
              } else {
                await builder.createItem(toPayload(step.draft, resolveParent(step.parentRef)));
              }
            }),
          "tạo",
        ),
      );
    },
  });

  usePageAction({
    id: "update-course-content",
    label: isPublished
      ? "Gửi đề xuất sửa học liệu (khóa đã xuất bản, cần kiểm duyệt)"
      : "Sửa tuần, bài học và học liệu trong giáo trình",
    policy: "confirm",
    risk: "write",
    paramsHint: UPDATE_HINT,
    enabled: canUpdate,
    run: async (value) => {
      const { items } = parsePageActionPayload(value);
      const pairs = resolveEntities(items).map((entity, i) => ({ entity, change: items[i] }));
      const client = getRpcClient(CatalogService);
      let pendingReviewCount = 0;

      const message = await runAndRefresh(() =>
        runBatch(
          pairs,
          ({ entity }) => getEntityTitle(entity),
          ({ entity, change }) =>
            withReadableError(async () => {
              const title = change.title.trim() || getEntityTitle(entity);
              if (entity.kind === "week") {
                await client.updateWeekModule({
                  id: entity.id,
                  courseId,
                  title,
                  summary: change.data.summary ?? entity.week.summary,
                });
                return;
              }
              if (entity.kind === "lesson") {
                const minutes = Number(change.data.minutes || entity.lesson.estimatedMinutes);
                if (!Number.isInteger(minutes) || minutes < 0) {
                  throw new Error("Thời lượng không hợp lệ.");
                }
                await client.updateLesson({
                  id: entity.id,
                  courseId,
                  title,
                  estimatedMinutes: minutes,
                });
                return;
              }
              const { item } = entity;
              const isQuiz =
                item.type === ItemType.PRACTICE_QUIZ || item.type === ItemType.GRADED_QUIZ;
              // Must not fall back to defaults: saving would overwrite the real quiz settings.
              const matrix = isQuiz
                ? ((await getRpcClient(AssessmentService).getQuizMatrix({ itemId: item.id }))
                    .matrix ?? null)
                : null;
              if (isQuiz && !matrix) {
                throw new Error("Chưa đọc được cấu hình bài kiểm tra, hãy sửa trong biểu mẫu.");
              }
              const current = toEditPayload(item, matrix);
              const draft = buildLearningItemDraft(
                change,
                banks,
                toDraft({ ...current, lessonId: entity.lesson.id }),
              );
              const isPending = await builder.updateItem({
                ...current,
                ...toPayload(draft, entity.lesson.id),
                quizMatrixId: undefined,
              });
              if (isPending) pendingReviewCount += 1;
            }),
          "cập nhật",
        ),
      );
      if (pendingReviewCount === 0) return message;
      await onRevisionsChanged();
      return `${message} ${pendingReviewCount} thay đổi đang chờ Quản trị viên duyệt, chưa áp dụng cho học viên.`;
    },
  });

  usePageAction({
    id: "delete-course-content",
    label: "Xóa vĩnh viễn tuần, bài học hoặc học liệu",
    policy: "confirm",
    risk: "destructive",
    paramsHint: DELETE_HINT,
    enabled: canRestructure,
    run: async (value) => {
      const { items } = parsePageActionPayload(value);
      const entities = resolveEntities(items);
      entities.forEach((entity, i) => assertSameTitle(items[i].title, getEntityTitle(entity)));

      // Deleting a parent already removes its children.
      const selected = new Set(entities.map((e) => e.id));
      const targets = entities.filter(
        (e) =>
          e.kind === "week" ||
          (!selected.has(e.week.id) && (e.kind === "lesson" || !selected.has(e.lesson.id))),
      );
      const client = getRpcClient(CatalogService);
      return runAndRefresh(() =>
        runBatch(
          targets,
          getEntityTitle,
          ({ kind, id }) =>
            withReadableError(async () => {
              if (kind === "week") await client.deleteWeekModule({ id, courseId });
              else if (kind === "lesson") await client.deleteLesson({ id, courseId });
              else await client.deleteLearningItem({ id, courseId });
            }),
          "xóa",
        ),
      );
    },
  });

  usePageAction({
    id: "reorder-course-content",
    label: "Sắp xếp lại thứ tự tuần, bài học hoặc học liệu",
    policy: "confirm",
    risk: "write",
    paramsHint: REORDER_HINT,
    enabled: canRestructure,
    run: async (value) => {
      const { items } = parsePageActionPayload(value);
      const [first] = resolveEntities(items);
      const ids = items.map((item) => item.id);
      const client = getRpcClient(CatalogService);
      return runAndRefresh(() =>
        withReadableError(async () => {
          if (first.kind === "week") {
            const orderedWeekModuleIds = parseOrderedIds(
              ids,
              (course?.weekModules ?? []).map((w) => w.id),
            );
            await client.reorderWeekModules({ courseId, orderedWeekModuleIds });
          } else if (first.kind === "lesson") {
            const orderedLessonIds = parseOrderedIds(
              ids,
              first.week.lessons.map((l) => l.id),
            );
            await client.reorderLessons({
              courseId,
              weekModuleId: first.week.id,
              orderedLessonIds,
            });
          } else {
            const orderedItemIds = parseOrderedIds(
              ids,
              first.lesson.items.map((i) => i.id),
            );
            await client.reorderLearningItems({
              courseId,
              lessonId: first.lesson.id,
              orderedItemIds,
            });
          }
          return `Đã sắp xếp lại ${ids.length} mục.`;
        }),
      );
    },
  });
}
