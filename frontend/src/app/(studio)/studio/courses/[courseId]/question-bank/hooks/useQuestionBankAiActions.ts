"use client";

import type { Question, QuestionBank } from "@/gen/assessment/v1/assessment_pb";
import {
  assertSameTitle,
  buildQuestionDraft,
  buildQuestionDrafts,
  runBatch,
  type BankQuestionDifficulty,
  type BankQuestionDraft,
  type BankQuestionType,
  type PageActionItem,
} from "@/lib/ai/course_authoring";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { usePageOutline } from "@/lib/ai_page_outline";
import { mapConnectError } from "@/lib/connect_error_mapper";
import {
  useAddQuestionToBankMutation,
  useCreateQuestionBankMutation,
  useDeleteQuestionBankMutation,
  useDeleteQuestionMutation,
  useUpdateQuestionMutation,
} from "@/lib/query_hooks";

const OUTLINE_QUESTION_CHARS = 240;
const BANK_CATEGORIES = ["PRACTICE", "MODULE_EXAM"];

const QUESTION_DATA_HINT =
  "questionType (SINGLE_CHOICE|MULTIPLE_CHOICE|TRUE_FALSE), difficulty (EASY|MEDIUM|HARD), optionA..optionF, correctOptions (vd: 'B' hoặc 'A,C'), explanation";

function toDraft(question: Question): BankQuestionDraft {
  return {
    text: question.text,
    questionType: (question.questionType || "SINGLE_CHOICE") as BankQuestionType,
    difficulty: (question.difficulty || "MEDIUM") as BankQuestionDifficulty,
    explanation: question.explanation,
    options: question.options.map(({ optionText, isCorrect }) => ({ optionText, isCorrect })),
  };
}

function describeQuestion(question: Question): string {
  const text = question.text.replace(/\s+/g, " ").trim();
  const clipped =
    text.length > OUTLINE_QUESTION_CHARS ? `${text.slice(0, OUTLINE_QUESTION_CHARS)}…` : text;
  return `  - "${clipped}" [id: ${question.id}] (${question.difficulty}, ${question.questionType})`;
}

/** The approval card may show the clipped outline text, so compare up to the ellipsis. */
function assertSameQuestion(proposed: string, actual: string): void {
  const text = actual.replace(/\s+/g, " ").trim();
  const isClipped = proposed.trim().endsWith("…") && text.length > OUTLINE_QUESTION_CHARS;
  assertSameTitle(proposed, isClipped ? `${text.slice(0, OUTLINE_QUESTION_CHARS)}…` : text);
}

async function withReadableError<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    throw new Error(mapConnectError(err, "Thao tác thất bại."));
  }
}

/** Registers every question-bank action the assistant can propose on this page. */
export function useQuestionBankAiActions({
  courseId,
  banks,
  selectedBank,
  onSelectBank,
  refetch,
}: {
  courseId: string;
  banks: QuestionBank[];
  selectedBank: QuestionBank | null;
  onSelectBank: (bankId: string | null) => void;
  refetch: () => Promise<unknown>;
}) {
  const createBank = useCreateQuestionBankMutation();
  const deleteBank = useDeleteQuestionBankMutation();
  const addQuestion = useAddQuestionToBankMutation();
  const updateQuestion = useUpdateQuestionMutation();
  const deleteQuestion = useDeleteQuestionMutation();

  const questions = selectedBank?.questions ?? [];
  const bankTitle = selectedBank?.title ?? "";
  const hasQuestions = questions.length > 0;

  usePageOutline(() => [
    "Các bộ câu hỏi của khóa học:",
    ...banks.map(
      (bank) =>
        `- "${bank.title}" [bankId: ${bank.id}] (${bank.category}, ${bank.questions.length} câu)${bank.id === selectedBank?.id ? " — ĐANG CHỌN" : ""}`,
    ),
    ...(selectedBank
      ? [`Câu hỏi trong bộ "${bankTitle}":`, ...questions.map(describeQuestion)]
      : []),
  ]);

  const resolveQuestions = (items: PageActionItem[]): Question[] => {
    if (items.length === 0) throw new Error("Chưa có câu hỏi nào được chọn.");
    return items.map(({ id, title }) => {
      const question = questions.find((q) => q.id === id);
      if (!question) throw new Error(`Không tìm thấy câu hỏi "${title}" trong bộ "${bankTitle}".`);
      return question;
    });
  };

  const addAll = async (bank: QuestionBank, drafts: BankQuestionDraft[], verb: string) => {
    try {
      return await runBatch(
        drafts,
        (draft) => draft.text,
        (draft) =>
          withReadableError(async () => {
            await addQuestion.mutateAsync({ bankId: bank.id, topic: bank.title, ...draft });
          }),
        verb,
      );
    } finally {
      await refetch();
    }
  };

  usePageAction({
    id: "create-question-bank",
    label: "Tạo bộ câu hỏi mới",
    policy: "confirm",
    risk: "write",
    paramsHint:
      "fields: [{ key: 'title', label: 'Tên bộ câu hỏi' }, { key: 'category', label: 'Loại (PRACTICE: luyện tập | MODULE_EXAM: bài thi tuần)' }, { key: 'description', label: 'Mô tả' }]. Bộ mới được tự động chọn sau khi tạo.",
    run: async (value) => {
      const { fields } = parsePageActionPayload(value);
      const title = (fields.title ?? "").trim();
      const category = (fields.category ?? "PRACTICE").trim().toUpperCase();
      if (!title) throw new Error("Tên bộ câu hỏi không được để trống.");
      if (!BANK_CATEGORIES.includes(category)) {
        throw new Error("Loại bộ câu hỏi phải là PRACTICE hoặc MODULE_EXAM.");
      }
      const bank = await withReadableError(() =>
        createBank.mutateAsync({
          courseId,
          title,
          category,
          description: (fields.description ?? "").trim(),
        }),
      );
      await refetch();
      onSelectBank(bank.id);
      return `Đã tạo và chọn bộ câu hỏi "${title}".`;
    },
  });

  usePageAction({
    id: "create-bank-questions",
    label: `Thêm câu hỏi vào bộ "${bankTitle}"`,
    policy: "confirm",
    risk: "write",
    paramsHint: `Thêm nhiều câu trong MỘT lần duyệt. items: [{ id: mã tạm duy nhất, title: nội dung câu hỏi, data: [{key, value}] }] với khóa ${QUESTION_DATA_HINT}`,
    enabled: Boolean(selectedBank),
    run: async (value) => {
      if (!selectedBank) throw new Error("Chưa chọn bộ câu hỏi.");
      return addAll(
        selectedBank,
        buildQuestionDrafts(parsePageActionPayload(value).items),
        `thêm vào bộ "${bankTitle}"`,
      );
    },
  });

  usePageAction({
    id: "update-bank-questions",
    label: `Sửa câu hỏi trong bộ "${bankTitle}"`,
    policy: "confirm",
    risk: "write",
    paramsHint: `items: [{ id: id thật trong pageOutline, title: nội dung mới đầy đủ (để rỗng nếu giữ nguyên), data: chỉ gồm khóa cần đổi trong ${QUESTION_DATA_HINT} }]`,
    enabled: hasQuestions,
    run: async (value) => {
      const { items } = parsePageActionPayload(value);
      const changes = resolveQuestions(items).map((question, i) => {
        // A clipped outline title is a label, not an edit.
        const isLabel = items[i].title.trim().endsWith("…") && !question.text.trim().endsWith("…");
        const item = isLabel ? { ...items[i], title: "" } : items[i];
        return { question, draft: buildQuestionDraft(item, toDraft(question)) };
      });
      try {
        return await runBatch(
          changes,
          ({ question }) => question.text,
          ({ question, draft }) =>
            withReadableError(async () => {
              await updateQuestion.mutateAsync({
                questionId: question.id,
                topic: question.topic,
                ...draft,
              });
            }),
          "cập nhật",
        );
      } finally {
        await refetch();
      }
    },
  });

  usePageAction({
    id: "copy-bank-questions",
    label: `Sao chép câu hỏi từ bộ "${bankTitle}" sang bộ khác`,
    policy: "confirm",
    risk: "write",
    paramsHint:
      "fields: [{ key: 'targetBank', label: 'Bộ đích', value: tên đầy đủ hoặc bankId }]; items: [{ id: id thật của câu hỏi, title }]. Để CHUYỂN câu hỏi: sao chép trước, xác nhận thành công, rồi mới dùng delete-bank-questions.",
    enabled: hasQuestions && banks.length > 1,
    run: async (value) => {
      const { fields, items } = parsePageActionPayload(value);
      const target = (fields.targetBank ?? "").trim();
      const matches = banks.filter(
        (bank) =>
          bank.id !== selectedBank?.id &&
          (bank.id === target || bank.title.trim().toLowerCase() === target.toLowerCase()),
      );
      if (matches.length !== 1) {
        throw new Error(
          matches.length > 1
            ? `Có nhiều bộ tên "${target}", hãy dùng bankId.`
            : `Không tìm thấy bộ đích "${target}".`,
        );
      }
      return addAll(
        matches[0],
        resolveQuestions(items).map(toDraft),
        `sao chép sang bộ "${matches[0].title}"`,
      );
    },
  });

  usePageAction({
    id: "delete-bank-questions",
    label: `Xóa vĩnh viễn câu hỏi khỏi bộ "${bankTitle}"`,
    policy: "confirm",
    risk: "destructive",
    paramsHint: "items: [{ id: id thật trong pageOutline, title: đúng nội dung câu hỏi hiện tại }]",
    enabled: hasQuestions,
    run: async (value) => {
      const { items } = parsePageActionPayload(value);
      const targets = resolveQuestions(items);
      targets.forEach((question, i) => assertSameQuestion(items[i].title, question.text));
      try {
        return await runBatch(
          targets,
          (question) => question.text,
          (question) =>
            withReadableError(async () => {
              const res = await deleteQuestion.mutateAsync({ questionId: question.id });
              if (!res.success) throw new Error(res.message || "Xóa câu hỏi thất bại.");
            }),
          "xóa",
        );
      } finally {
        await refetch();
      }
    },
  });

  usePageAction({
    id: "delete-question-bank",
    label: `Xóa vĩnh viễn bộ "${bankTitle}" và ${questions.length} câu hỏi bên trong`,
    policy: "confirm",
    risk: "destructive",
    paramsHint: "Không cần tham số, áp dụng cho bộ đang chọn.",
    enabled: Boolean(selectedBank),
    run: async () => {
      if (!selectedBank) throw new Error("Chưa chọn bộ câu hỏi.");
      const res = await withReadableError(() =>
        deleteBank.mutateAsync({ bankId: selectedBank.id, courseId }),
      );
      if (!res.success) throw new Error(res.message || "Xóa bộ câu hỏi thất bại.");
      onSelectBank(null);
      await refetch();
      return `Đã xóa bộ câu hỏi "${bankTitle}".`;
    },
  });
}
