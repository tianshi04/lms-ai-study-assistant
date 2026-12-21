"use client";

import { use, useEffect, useMemo, useState, Suspense } from "react";
import {
  CatalogService,
  CourseStatus,
  ItemType,
  LearningItemRevisionStatus,
  type WeekModule,
  type Lesson,
  type LearningItem,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import {
  useCancelItemRevisionMutation,
  useCourseItemRevisionsQuery,
} from "@/lib/queries/useCatalogQueries";
import { AssessmentService } from "@/gen/assessment/v1/assessment_pb";
import { getRpcClient } from "@/lib/connect_client";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/ui/Toast";
import { Progress } from "@/components/ui/Progress";

import { protoTrackToItem } from "@/lib/subtitle_languages";
import { useCourseBuilder, type LearningItemPayload } from "./hooks/useCourseBuilder";
import { usePointerDragOrder } from "./hooks/usePointerDragOrder";
import { useScormActions } from "./hooks/useScormActions";

import { CourseHeaderBanner } from "./components/CourseHeaderBanner";
import { SyllabusTree } from "./components/SyllabusTree";
import { WeekFormModal } from "./components/modals/WeekFormModal";
import { LessonFormModal } from "./components/modals/LessonFormModal";
import { LearningItemFormModal } from "./components/modals/LearningItemFormModal";
import { ScormReviewModal } from "./components/modals/ScormReviewModal";
import { ItemRevisionHistoryModal } from "./components/modals/ItemRevisionHistoryModal";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { setStudioActiveContext } from "@/lib/studio_ai_context_store";
import { Button } from "@/components/ui/Button";
import { Trash2 } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";

function InstructorCourseBuilderContent({ params }: { params: Promise<{ courseId: string }> }) {
  const resolvedParams = use(params);
  const courseId = resolvedParams.courseId;

  const { userId, isInstructorOrAdmin } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  // Custom Hooks
  const builder = useCourseBuilder(courseId);
  const scorm = useScormActions(courseId);
  const isPublished = builder.course?.status === CourseStatus.PUBLISHED;
  const canEditCourseCurriculum = Boolean(
    isInstructorOrAdmin ||
    (userId &&
      builder.course &&
      (builder.course.ownerId === userId ||
        (builder.course.coInstructorIds || []).includes(userId) ||
        (builder.course.taIds || []).includes(userId))),
  );
  const {
    data: courseRevisions = [],
    isLoading: loadingRevisions,
    isError: errorRevisions,
    refetch: refetchRevisions,
  } = useCourseItemRevisionsQuery(courseId, isPublished);
  const cancelRevisionMutation = useCancelItemRevisionMutation();
  const [cancellingRevisionId, setCancellingRevisionId] = useState<string | null>(null);
  const revisionsByItemId = useMemo(() => {
    const map: Record<string, LearningItemRevision> = {};
    for (const rev of courseRevisions) {
      if (rev.status === LearningItemRevisionStatus.PENDING_REVIEW) {
        map[rev.itemId] = rev;
      } else if (!map[rev.itemId]) {
        map[rev.itemId] = rev;
      }
    }
    return map;
  }, [courseRevisions]);

  const handleCancelRevision = async (revisionId: string) => {
    if (cancellingRevisionId) return;
    setCancellingRevisionId(revisionId);
    try {
      await cancelRevisionMutation.mutateAsync({ revisionId, courseId });
      toast.info("Đã hủy đề xuất cập nhật học liệu.");
      await refetchRevisions();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Hủy đề xuất thất bại.");
    } finally {
      setCancellingRevisionId(null);
    }
  };

  // Modals Visibility & Active Form States
  const [showWeekModal, setShowWeekModal] = useState(false);
  const [showRevisionHistoryModal, setShowRevisionHistoryModal] = useState(false);
  const [showLessonModal, setShowLessonModal] = useState<string | null>(null); // weekModuleId
  const [showItemModal, setShowItemModal] = useState<string | null>(null); // lessonId

  const [editingWeek, setEditingWeek] = useState<WeekModule | null>(null);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [editingItem, setEditingItem] = useState<(LearningItemPayload & { id: string }) | null>(
    null,
  );

  useEffect(() => {
    const course = builder.course;
    if (!course) {
      setStudioActiveContext(null);
      return;
    }
    const weeks = (course.weekModules ?? []).map((w, idx) => ({
      weekNumber: w.weekNumber || idx + 1,
      title: w.title,
      lessons: (w.lessons ?? []).map((l) => ({
        title: l.title,
        items: (l.items ?? []).map((it) => ({
          title: it.title,
          type: ItemType[it.type] ?? String(it.type),
        })),
      })),
    }));
    const lessonCount = weeks.reduce((acc, w) => acc + w.lessons.length, 0);
    const itemCount = weeks.reduce(
      (acc, w) => acc + w.lessons.reduce((la, l) => la + l.items.length, 0),
      0,
    );
    setStudioActiveContext({
      pageType: "studio_curriculum",
      courseId: course.id,
      courseTitle: course.title,
      courseStatus: CourseStatus[course.status] ?? String(course.status),
      weekCount: weeks.length,
      lessonCount,
      itemCount,
      weeks,
    });
    return () => setStudioActiveContext(null);
  }, [builder.course]);

  usePageAction({
    id: "open-create-week-modal",
    label: "Mở hộp thoại thêm tuần học mới vào giáo trình",
    policy: "auto",
    enabled: Boolean(builder.course && !isPublished),
    run: () => {
      setEditingWeek(null);
      setShowWeekModal(true);
      return "Đã mở hộp thoại thêm tuần học mới.";
    },
  });

  usePageAction({
    id: "create-course-week",
    label: "Tạo một tuần học mới trong giáo trình khóa học",
    policy: "confirm",
    paramsHint:
      "fields: [{ key: 'title', label: 'Tên tuần học' }, { key: 'summary', label: 'Tóm tắt mục tiêu tuần' }]",
    enabled: Boolean(builder.course && !isPublished && !builder.saving),
    run: async (value) => {
      const parsed = parsePageActionPayload(value);
      const weekTitle = (parsed.fields.title ?? parsed.raw).trim();
      const weekSummary = (parsed.fields.summary ?? "").trim();
      if (!weekTitle) {
        throw new Error("Cần cung cấp tên tuần học để tạo mới.");
      }
      const ok = await builder.handleCreateWeek(weekTitle, weekSummary);
      if (!ok) {
        throw new Error("Tạo tuần học thất bại.");
      }
      return `Đã tạo tuần học "${weekTitle}" thành công.`;
    },
  });

  // 60FPS Drag Engine
  const dragEngine = usePointerDragOrder({
    isInstructorOrAdmin: canEditCourseCurriculum && !isPublished,
    onReorderWeeks: builder.handleReorderWeeks,
    onReorderLessons: builder.handleReorderLessons,
    onReorderItems: builder.handleReorderItems,
  });

  // Handler for Editing Item (loads quiz matrix if quiz type)
  const handleOpenEditItemModal = async (item: LearningItem) => {
    let qMatrix = null;
    if (item.type === ItemType.PRACTICE_QUIZ || item.type === ItemType.GRADED_QUIZ) {
      try {
        const assessmentClient = getRpcClient(AssessmentService);
        const matrixRes = await assessmentClient.getQuizMatrix({ itemId: item.id });
        qMatrix = matrixRes.matrix;
      } catch (err) {
        console.warn("Failed to load quiz matrix:", err);
      }
    }

    const parentLesson = builder.course?.weekModules
      ?.flatMap((w) => w.lessons || [])
      .find((l) => l.items?.some((it) => it.id === item.id));
    const pendingRev =
      isPublished &&
      revisionsByItemId[item.id]?.status === LearningItemRevisionStatus.PENDING_REVIEW
        ? revisionsByItemId[item.id]
        : null;

    const quizzesSource = pendingRev ? pendingRev.proposedInVideoQuizzes : item.inVideoQuizzes;

    setEditingItem({
      id: item.id,
      lessonId: parentLesson?.id || "",
      title: pendingRev ? pendingRev.proposedTitle : item.title,
      type: item.type,
      estimatedMinutes: pendingRev ? pendingRev.proposedEstimatedMinutes : item.estimatedMinutes,
      videoUrl: pendingRev ? pendingRev.proposedVideoUrl : item.videoUrl || "",
      subtitleTracks: (pendingRev
        ? pendingRev.proposedSubtitleTracks
        : item.subtitleTracks || []
      ).map(protoTrackToItem),
      readingMarkdown: pendingRev ? pendingRev.proposedReadingMarkdown : item.readingMarkdown || "",
      inVideoQuizzes: quizzesSource
        ? quizzesSource.map((q) => ({
            timestampSeconds: q.timestampSeconds,
            question: q.question,
            options: q.options ? Array.from(q.options) : [],
            correctOptionIndex: q.correctOptionIndex,
            explanation: q.explanation || "",
          }))
        : [],
      starterCode: pendingRev ? pendingRev.proposedStarterCode : item.starterCode || "",
      testCasesJson: item.testCasesJson || "",
      language: item.language || "",
      rubricCriteriaJson: item.rubricCriteriaJson || "",
      essayGradingMode: item.essayGradingMode,
      requiredPeerReviews: item.requiredPeerReviews || 3,
      coldStartHours: item.coldStartHours || 48,
      essayMaxAttempts: item.essayMaxAttempts ?? 3,
      quizBankId: qMatrix?.bankId || item.quizMatrixId || "",
      quizMatrixId: item.quizMatrixId || "",
      quizTimeLimit: qMatrix?.timeLimitMinutes ?? 45,
      quizPassingThreshold: qMatrix?.passingThresholdPercent ?? 80,
      quizEasyCount: qMatrix ? qMatrix.easyCount : 4,
      quizMediumCount: qMatrix ? qMatrix.mediumCount : 4,
      quizHardCount: qMatrix ? qMatrix.hardCount : 2,
      quizMaxAttempts: qMatrix?.maxAttempts ?? 3,
      quizCooldownHours: qMatrix?.cooldownHours ?? 8,
    });
  };

  const handleConfirmScormImport = async (scormKey: string, targetCourseId: string) => {
    try {
      const client = getRpcClient(CatalogService);
      await client.importCourseFromScorm({
        scormObjectKey: scormKey,
        courseId: targetCourseId,
      });
      toast.success("Đã import dữ liệu SCORM vào khóa học thành công!");
      scorm.setShowScormReviewModal(false);
      await builder.refreshAfterMutation();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Import SCORM thất bại.";
      toast.error(msg);
    }
  };

  if (builder.loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col justify-center items-center py-24">
        <div className="flex-1 flex items-center justify-center py-24">
          <div className="flex items-center gap-3 text-muted-foreground">
            <Progress.Circular size="md" />
            <span aria-live="polite" className="text-sm font-medium">
              {"Đang tải cấu trúc bài giảng khóa học…"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Course Header Banner */}
        {builder.course && (
          <CourseHeaderBanner
            course={builder.course}
            submittingLaunch={builder.submittingLaunch}
            saving={builder.saving}
            scormImporting={scorm.scormImporting}
            revisionCount={courseRevisions.length}
            pendingRevisionCount={
              courseRevisions.filter((r) => r.status === LearningItemRevisionStatus.PENDING_REVIEW)
                .length
            }
            onOpenRevisionHistory={() => setShowRevisionHistoryModal(true)}
            onSubmitForLaunch={builder.handleSubmitForLaunch}
            onExportScorm={scorm.handleExportScorm}
            onImportScormFile={scorm.handleImportScormFile}
          />
        )}

        {/* Syllabus Tree View */}
        <SyllabusTree
          course={builder.course}
          isInstructorOrAdmin={canEditCourseCurriculum}
          isPublished={isPublished}
          revisionsByItemId={revisionsByItemId}
          onCancelRevision={handleCancelRevision}
          activeDraggingWeekId={dragEngine.activeDraggingWeekId}
          activeDraggingLessonId={dragEngine.activeDraggingLessonId}
          activeDraggingItemId={dragEngine.activeDraggingItemId}
          onWeekPointerDown={dragEngine.handleWeekPointerDown}
          onWeekPointerMove={dragEngine.handleWeekPointerMove}
          onWeekPointerUp={dragEngine.handleWeekPointerUp}
          onLessonPointerDown={dragEngine.handleLessonPointerDown}
          onLessonPointerMove={dragEngine.handleLessonPointerMove}
          onLessonPointerUp={dragEngine.handleLessonPointerUp}
          onItemPointerDown={dragEngine.handleItemPointerDown}
          onItemPointerMove={dragEngine.handleItemPointerMove}
          onItemPointerUp={dragEngine.handleItemPointerUp}
          onAddWeek={() => setShowWeekModal(true)}
          onEditWeek={(week) => setEditingWeek(week)}
          onDeleteWeek={builder.handleDeleteWeek}
          onAddLesson={(weekId) => setShowLessonModal(weekId)}
          onEditLesson={(lesson) => setEditingLesson(lesson)}
          onDeleteLesson={builder.handleDeleteLesson}
          onAddItem={(lessonId) => setShowItemModal(lessonId)}
          onEditItem={handleOpenEditItemModal}
          onDeleteItem={builder.handleDeleteItem}
        />
      </main>

      {/* Modal: Learning Item Revision History */}
      <ItemRevisionHistoryModal
        isOpen={showRevisionHistoryModal}
        onClose={() => setShowRevisionHistoryModal(false)}
        revisions={courseRevisions}
        isLoading={loadingRevisions}
        isError={errorRevisions}
        onRetry={() => refetchRevisions()}
        cancellingRevisionId={cancellingRevisionId}
        onCancelRevision={handleCancelRevision}
      />

      {/* Modal: Create Week Module */}
      <WeekFormModal
        isOpen={showWeekModal}
        onClose={() => setShowWeekModal(false)}
        onSubmit={(title, summary) => builder.handleCreateWeek(title, summary)}
        saving={builder.saving}
      />

      {/* Modal: Edit Week Module */}
      {editingWeek && (
        <WeekFormModal
          isOpen={Boolean(editingWeek)}
          onClose={() => setEditingWeek(null)}
          onSubmit={(title, summary) => builder.handleUpdateWeek(editingWeek.id, title, summary)}
          initialTitle={editingWeek.title}
          initialSummary={editingWeek.summary}
          isEdit
          saving={builder.saving}
        />
      )}

      {/* Modal: Create Lesson */}
      {showLessonModal && (
        <LessonFormModal
          isOpen={Boolean(showLessonModal)}
          onClose={() => setShowLessonModal(null)}
          onSubmit={(title, minutes) => builder.handleCreateLesson(showLessonModal, title, minutes)}
          saving={builder.saving}
        />
      )}

      {/* Modal: Edit Lesson */}
      {editingLesson && (
        <LessonFormModal
          isOpen={Boolean(editingLesson)}
          onClose={() => setEditingLesson(null)}
          onSubmit={(title, minutes) =>
            builder.handleUpdateLesson(editingLesson.id, title, minutes)
          }
          initialTitle={editingLesson.title}
          initialMinutes={editingLesson.estimatedMinutes}
          derivedItemsMinutes={(editingLesson.items ?? []).reduce(
            (sum, it) => sum + (it.estimatedMinutes || 0),
            0,
          )}
          isEdit
          saving={builder.saving}
        />
      )}

      {/* Modal: Create Learning Item */}
      {showItemModal && (
        <LearningItemFormModal
          courseId={courseId}
          isOpen={Boolean(showItemModal)}
          onClose={() => setShowItemModal(null)}
          onSubmit={(payload) => builder.handleCreateItem({ ...payload, lessonId: showItemModal })}
          questionBanks={builder.questionBanks}
          saving={builder.saving}
        />
      )}

      {/* Modal: Edit Learning Item */}
      {editingItem && (
        <LearningItemFormModal
          courseId={courseId}
          isOpen={Boolean(editingItem)}
          onClose={() => setEditingItem(null)}
          onSubmit={async (payload) => {
            const ok = await builder.handleUpdateItem({
              ...payload,
              id: editingItem.id,
              lessonId: editingItem.lessonId || payload.lessonId,
            });
            if (ok && isPublished) {
              await refetchRevisions();
              queryClient.invalidateQueries({ queryKey: ["pendingItemRevisions"] });
              queryClient.invalidateQueries({ queryKey: ["adminCatalogStats"] });
              queryClient.invalidateQueries({ queryKey: ["organizationCatalogStats"] });
            }
            return ok;
          }}
          questionBanks={builder.questionBanks}
          initialData={editingItem}
          isEdit
          isPublished={isPublished}
          pendingRevision={revisionsByItemId[editingItem.id] ?? null}
          saving={builder.saving}
        />
      )}

      {/* Modal: SCORM Review */}
      <ScormReviewModal
        isOpen={scorm.showScormReviewModal}
        onClose={() => scorm.setShowScormReviewModal(false)}
        scormPreviewCourse={scorm.scormPreviewCourse}
        scormObjectKey={scorm.scormObjectKey}
        courseId={courseId}
        scormImporting={scorm.scormImporting}
        onConfirmImport={handleConfirmScormImport}
      />

      {/* Confirm Delete Alert Dialog */}
      <Dialog
        open={Boolean(builder.confirmDeleteTarget)}
        onOpenChange={(open) => {
          if (!open) builder.setConfirmDeleteTarget(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />} />
            <Dialog.Title>
              {builder.confirmDeleteTarget?.type === "week"
                ? "Xác nhận xóa Tuần học"
                : builder.confirmDeleteTarget?.type === "lesson"
                  ? "Xác nhận xóa Bài học"
                  : "Xác nhận xóa Học liệu"}
            </Dialog.Title>
            <Dialog.Description>
              {builder.confirmDeleteTarget?.type === "week"
                ? "Xóa tuần học này sẽ xóa toàn bộ bài học và học liệu bên trong. Bạn có chắc chắn?"
                : builder.confirmDeleteTarget?.type === "lesson"
                  ? "Xóa bài học này sẽ xóa toàn bộ học liệu thuộc bài học. Bạn có chắc chắn?"
                  : "Hành động này sẽ xóa vĩnh viễn học liệu khỏi bài học. Bạn có chắc chắn?"}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => builder.setConfirmDeleteTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
              onClick={builder.executeConfirmDelete}
            >
              Xóa vĩnh viễn
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </div>
  );
}

export default function InstructorCourseBuilderPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center animate-pulse text-muted-foreground">
          Đang tải cấu trúc khóa học…
        </div>
      }
    >
      <InstructorCourseBuilderContent params={params} />
    </Suspense>
  );
}
