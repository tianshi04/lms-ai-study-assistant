/**
 * Pure parsing & validation for AI-proposed course authoring payloads
 * (curriculum content and question-bank questions).
 *
 * Applies the same rules as the Studio forms so an approved proposal is either
 * valid or rejected with a message the assistant can act on. Has no runtime
 * dependency on generated stubs, so it runs directly under `node --test`.
 */

export interface PageActionItem {
  id: string;
  title: string;
  data: Record<string, string>;
}

export const LEARNING_ITEM_TYPES = [
  "VIDEO",
  "READING",
  "PRACTICE_QUIZ",
  "GRADED_QUIZ",
  "AUTO_GRADED_LAB",
  "PEER_REVIEW",
] as const;
export type LearningItemTypeName = (typeof LEARNING_ITEM_TYPES)[number];

export const CONTENT_KINDS = ["week", "lesson", "item"] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

const DEFAULT_LESSON_MINUTES = 30;
const DEFAULT_ITEM_MINUTES = 10;
const MIN_LAB_TEST_CASES = 3;
const MIN_QUESTION_OPTIONS = 2;
const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;

const QUIZ_COUNT_KEYS = {
  EASY: "easyCount",
  MEDIUM: "mediumCount",
  HARD: "hardCount",
} as const;

export interface QuestionBankSummary {
  id: string;
  title: string;
  counts: { EASY: number; MEDIUM: number; HARD: number };
}

export interface LearningItemDraft {
  title: string;
  type: LearningItemTypeName;
  estimatedMinutes: number;
  videoUrl?: string;
  readingMarkdown?: string;
  starterCode?: string;
  testCasesJson?: string;
  language?: string;
  rubricCriteriaJson?: string;
  quizBankId?: string;
  quizEasyCount?: number;
  quizMediumCount?: number;
  quizHardCount?: number;
  quizTimeLimit?: number;
  quizPassingThreshold?: number;
  quizMaxAttempts?: number;
}

export type ContentPlanStep =
  | { kind: "week"; ref: string; title: string; summary: string }
  | { kind: "lesson"; ref: string; parentRef: string; title: string; estimatedMinutes: number }
  | { kind: "item"; ref: string; parentRef: string; draft: LearningItemDraft };

function read(data: Record<string, string>, key: string): string | undefined {
  const value = data[key];
  return value === undefined ? undefined : value.trim();
}

function parseInteger(
  data: Record<string, string>,
  key: string,
  label: string,
  min: number,
): number | undefined {
  const raw = read(data, key);
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${label} phải là số nguyên từ ${min} trở lên (nhận được "${raw}").`);
  }
  return value;
}

function parseJsonArray(raw: string, label: string): Record<string, unknown>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${label} không phải JSON hợp lệ.`);
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((entry) => typeof entry !== "object" || entry === null || Array.isArray(entry))
  ) {
    throw new Error(`${label} phải là một mảng JSON gồm các đối tượng.`);
  }
  return parsed as Record<string, unknown>[];
}

function normalizeTestCases(raw: string): string {
  const cases = parseJsonArray(raw, "Test case");
  if (cases.length < MIN_LAB_TEST_CASES) {
    throw new Error(`Bài lab cần ít nhất ${MIN_LAB_TEST_CASES} test case (có ${cases.length}).`);
  }
  if (cases.some((tc) => tc.input === undefined || tc.expected === undefined)) {
    throw new Error('Mỗi test case cần đủ "input" và "expected".');
  }
  if (cases.some((tc) => tc.is_hidden === true)) return JSON.stringify(cases, null, 2);
  // Same default as the Studio form: hide the last third when none is marked hidden.
  const hiddenFrom = Math.ceil((cases.length * 2) / 3);
  return JSON.stringify(
    cases.map((tc, i) => ({ ...tc, is_hidden: i >= hiddenFrom })),
    null,
    2,
  );
}

function normalizeRubric(raw: string): string {
  const criteria = parseJsonArray(raw, "Tiêu chí chấm");
  if (criteria.length === 0) throw new Error("Bài tự luận cần ít nhất 1 tiêu chí chấm.");
  return JSON.stringify(
    criteria.map((c, i) => {
      const title = typeof c.title === "string" ? c.title.trim() : "";
      const maxScore = Number(c.max_score);
      if (!title) throw new Error(`Tiêu chí chấm #${i + 1} chưa có tên.`);
      if (!Number.isFinite(maxScore) || maxScore <= 0) {
        throw new Error(`Điểm tối đa của tiêu chí "${title}" phải lớn hơn 0.`);
      }
      return {
        criteria_id: `c${i + 1}`,
        title,
        max_score: maxScore,
        description: typeof c.description === "string" ? c.description : "",
      };
    }),
    null,
    2,
  );
}

function validateQuiz(draft: LearningItemDraft, banks: QuestionBankSummary[]): void {
  const bank = banks.find((b) => b.id === draft.quizBankId);
  if (!bank) {
    throw new Error(
      draft.quizBankId
        ? `Không tìm thấy bộ câu hỏi "${draft.quizBankId}" trong khóa học.`
        : "Bài kiểm tra cần bankId của một bộ câu hỏi đã có trong khóa học.",
    );
  }
  const requested = {
    EASY: draft.quizEasyCount ?? 0,
    MEDIUM: draft.quizMediumCount ?? 0,
    HARD: draft.quizHardCount ?? 0,
  };
  if (requested.EASY + requested.MEDIUM + requested.HARD === 0) {
    throw new Error("Bài kiểm tra cần ít nhất 1 câu (easyCount, mediumCount, hardCount).");
  }
  for (const level of ["EASY", "MEDIUM", "HARD"] as const) {
    if (requested[level] > bank.counts[level]) {
      throw new Error(
        `Bộ "${bank.title}" chỉ có ${bank.counts[level]} câu ${level}, không đủ ${QUIZ_COUNT_KEYS[level]}=${requested[level]}.`,
      );
    }
  }
}

/**
 * Builds a learning item from AI data. With `existing`, only the supplied keys change
 * and the item type is kept.
 */
export function buildLearningItemDraft(
  item: PageActionItem,
  banks: QuestionBankSummary[],
  existing?: LearningItemDraft,
): LearningItemDraft {
  const { data } = item;
  const title = item.title.trim() || existing?.title || "";
  if (!title) throw new Error("Học liệu chưa có tiêu đề.");

  const rawType = read(data, "type")?.toUpperCase();
  const type = existing?.type ?? LEARNING_ITEM_TYPES.find((t) => t === rawType);
  if (!type) {
    throw new Error(`Loại học liệu "${rawType ?? ""}" không hợp lệ.`);
  }
  if (existing && rawType && rawType !== existing.type) {
    throw new Error("Không thể đổi loại của học liệu đã có. Hãy tạo học liệu mới.");
  }

  const draft: LearningItemDraft = {
    ...existing,
    title,
    type,
    estimatedMinutes:
      parseInteger(data, "minutes", "Thời lượng", 1) ??
      existing?.estimatedMinutes ??
      DEFAULT_ITEM_MINUTES,
  };

  if (type === "VIDEO") {
    const videoUrl = read(data, "videoUrl");
    if (videoUrl) {
      if (!/^https?:\/\//i.test(videoUrl)) {
        throw new Error("Đường dẫn video phải bắt đầu bằng http:// hoặc https://.");
      }
      draft.videoUrl = videoUrl;
    }
    return draft;
  }

  if (type === "PRACTICE_QUIZ" || type === "GRADED_QUIZ") {
    const quizKeys = [
      "bankId",
      "easyCount",
      "mediumCount",
      "hardCount",
      "timeLimit",
      "passingThreshold",
      "maxAttempts",
    ];
    if (existing && !quizKeys.some((key) => read(data, key))) return draft;

    draft.quizBankId = read(data, "bankId") || draft.quizBankId;
    draft.quizEasyCount = parseInteger(data, "easyCount", "Số câu dễ", 0) ?? draft.quizEasyCount;
    draft.quizMediumCount =
      parseInteger(data, "mediumCount", "Số câu trung bình", 0) ?? draft.quizMediumCount;
    draft.quizHardCount = parseInteger(data, "hardCount", "Số câu khó", 0) ?? draft.quizHardCount;
    draft.quizTimeLimit =
      parseInteger(data, "timeLimit", "Thời gian làm bài", 1) ?? draft.quizTimeLimit;
    draft.quizMaxAttempts =
      parseInteger(data, "maxAttempts", "Số lượt làm bài", 1) ?? draft.quizMaxAttempts;
    const threshold = parseInteger(data, "passingThreshold", "Điểm đạt (%)", 1);
    if (threshold !== undefined && threshold > 100) {
      throw new Error("Điểm đạt (%) không được vượt quá 100.");
    }
    draft.quizPassingThreshold = threshold ?? draft.quizPassingThreshold;
    validateQuiz(draft, banks);
    return draft;
  }

  const markdown = read(data, "readingMarkdown");
  if (markdown) draft.readingMarkdown = markdown;

  if (type === "READING") {
    if (!draft.readingMarkdown && !existing) throw new Error("Bài đọc cần readingMarkdown.");
    return draft;
  }

  if (type === "AUTO_GRADED_LAB") {
    const starterCode = data.starterCode;
    if (starterCode?.trim()) draft.starterCode = starterCode;
    const testCases = read(data, "testCasesJson");
    if (testCases) draft.testCasesJson = normalizeTestCases(testCases);
    if (!draft.testCasesJson) throw new Error("Bài lab cần testCasesJson.");
    draft.language = draft.language || "python";
    return draft;
  }

  const rubric = read(data, "rubricJson");
  if (rubric) draft.rubricCriteriaJson = normalizeRubric(rubric);
  if (!draft.rubricCriteriaJson) throw new Error("Bài tự luận cần rubricJson.");
  return draft;
}

export interface ExistingContentRefs {
  weekIds: ReadonlySet<string>;
  lessonIds: ReadonlySet<string>;
}

/**
 * Turns approved items into ordered creation steps (weeks, then lessons, then items).
 * Everything is validated up front so nothing is written when the proposal is wrong.
 */
export function buildContentPlan(
  items: PageActionItem[],
  existing: ExistingContentRefs,
  banks: QuestionBankSummary[],
): ContentPlanStep[] {
  if (items.length === 0) throw new Error("Chưa có nội dung nào được chọn để tạo.");

  const kinds = new Map<string, ContentKind>();
  for (const item of items) {
    const kind = CONTENT_KINDS.find((k) => k === read(item.data, "kind")?.toLowerCase());
    if (!kind) throw new Error(`"${item.title}": kind phải là week, lesson hoặc item.`);
    if (kinds.has(item.id)) throw new Error(`Mã "${item.id}" bị trùng trong đề xuất.`);
    kinds.set(item.id, kind);
  }

  const steps = items.map((item): ContentPlanStep => {
    try {
      const kind = kinds.get(item.id) as ContentKind;
      const title = item.title.trim();
      if (!title) throw new Error("Chưa có tiêu đề.");
      if (kind === "week") {
        return { kind, ref: item.id, title, summary: read(item.data, "summary") ?? "" };
      }

      const parentRef = read(item.data, "parent") ?? "";
      const parentKind = kind === "lesson" ? "week" : "lesson";
      const existingIds = kind === "lesson" ? existing.weekIds : existing.lessonIds;
      if (kinds.get(parentRef) !== parentKind && !existingIds.has(parentRef)) {
        throw new Error(
          kind === "lesson"
            ? `Không tìm thấy tuần cha "${parentRef}" (có thể tuần đó đã bị bỏ chọn).`
            : `Không tìm thấy bài học cha "${parentRef}" (có thể bài đó đã bị bỏ chọn).`,
        );
      }
      if (kind === "lesson") {
        return {
          kind,
          ref: item.id,
          parentRef,
          title,
          estimatedMinutes:
            parseInteger(item.data, "minutes", "Thời lượng", 1) ?? DEFAULT_LESSON_MINUTES,
        };
      }
      return { kind, ref: item.id, parentRef, draft: buildLearningItemDraft(item, banks) };
    } catch (err) {
      throw new Error(`"${item.title || item.id}": ${(err as Error).message}`);
    }
  });

  const order: Record<ContentKind, number> = { week: 0, lesson: 1, item: 2 };
  return steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => order[a.step.kind] - order[b.step.kind] || a.index - b.index)
    .map(({ step }) => step);
}

/** Validates that `ids` is exactly a permutation of `currentIds`. */
export function parseOrderedIds(ids: string[], currentIds: string[]): string[] {
  const current = new Set(currentIds);
  if (
    ids.length !== currentIds.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !current.has(id))
  ) {
    throw new Error("Danh sách thứ tự mới phải chứa đủ và đúng các mục hiện có, mỗi mục một lần.");
  }
  return ids;
}

/**
 * Guards deletions: the title shown on the approval card must be the real one, so the user
 * cannot approve one name while another entity is removed.
 */
export function assertSameTitle(proposed: string, actual: string): void {
  const normalize = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim();
  if (normalize(proposed) !== normalize(actual)) {
    throw new Error(`Tên "${proposed}" không khớp với mục thật "${actual}". Chưa xóa gì.`);
  }
}

export type BankQuestionType = "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "TRUE_FALSE";
export type BankQuestionDifficulty = "EASY" | "MEDIUM" | "HARD";

export interface BankQuestionDraft {
  text: string;
  questionType: BankQuestionType;
  difficulty: BankQuestionDifficulty;
  explanation: string;
  options: { optionText: string; isCorrect: boolean }[];
}

const QUESTION_TYPES: readonly BankQuestionType[] = [
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
];
const DIFFICULTIES: readonly BankQuestionDifficulty[] = ["EASY", "MEDIUM", "HARD"];

/** Builds a question from AI data. With `existing`, only the supplied keys change. */
export function buildQuestionDraft(
  item: PageActionItem,
  existing?: BankQuestionDraft,
): BankQuestionDraft {
  const { data } = item;
  const text = item.title.trim() || existing?.text || "";
  if (!text) throw new Error("Nội dung câu hỏi không được để trống.");

  const rawType = read(data, "questionType")?.toUpperCase();
  const questionType = rawType
    ? QUESTION_TYPES.find((t) => t === rawType)
    : (existing?.questionType ?? "SINGLE_CHOICE");
  if (!questionType) throw new Error(`Loại câu hỏi "${rawType}" không được hỗ trợ.`);

  const rawDifficulty = read(data, "difficulty")?.toUpperCase();
  const difficulty = rawDifficulty
    ? DIFFICULTIES.find((d) => d === rawDifficulty)
    : (existing?.difficulty ?? "MEDIUM");
  if (!difficulty) throw new Error(`Độ khó "${rawDifficulty}" phải là EASY, MEDIUM hoặc HARD.`);

  const options = OPTION_LETTERS.map((letter, i) => ({
    letter,
    optionText: read(data, `option${letter}`) || existing?.options[i]?.optionText || "",
    isCorrect: existing?.options[i]?.isCorrect ?? false,
  })).filter((option) => option.optionText);
  if (options.length < MIN_QUESTION_OPTIONS) {
    throw new Error(`Cần ít nhất ${MIN_QUESTION_OPTIONS} phương án trả lời.`);
  }

  const rawCorrect = read(data, "correctOptions");
  if (rawCorrect) {
    const letters = new Set(
      rawCorrect
        .toUpperCase()
        .split(/[\s,;]+/)
        .filter(Boolean),
    );
    for (const letter of letters) {
      if (!options.some((option) => option.letter === letter)) {
        throw new Error(`Đáp án đúng "${letter}" không khớp phương án nào.`);
      }
    }
    for (const option of options) option.isCorrect = letters.has(option.letter);
  }

  const correctCount = options.filter((option) => option.isCorrect).length;
  if (correctCount === 0) throw new Error("Câu hỏi chưa có đáp án đúng (correctOptions).");
  if (questionType !== "MULTIPLE_CHOICE" && correctCount > 1) {
    throw new Error("Câu hỏi một đáp án chỉ được có 1 đáp án đúng.");
  }

  return {
    text,
    questionType,
    difficulty,
    explanation: read(data, "explanation") ?? existing?.explanation ?? "",
    options: options.map(({ optionText, isCorrect }) => ({ optionText, isCorrect })),
  };
}

/** Builds every question before anything is saved, naming the first one that is invalid. */
export function buildQuestionDrafts(items: PageActionItem[]): BankQuestionDraft[] {
  if (items.length === 0) throw new Error("Chưa có câu hỏi nào được chọn.");
  return items.map((item, i) => {
    try {
      return buildQuestionDraft(item);
    } catch (err) {
      throw new Error(`Câu ${i + 1}: ${(err as Error).message}`);
    }
  });
}

/**
 * Runs approved writes one by one, continuing past failures, and reports exactly what
 * was and was not saved. Throws only when nothing succeeded.
 */
export async function runBatch<T>(
  entries: readonly T[],
  label: (entry: T) => string,
  run: (entry: T) => Promise<void>,
  verb: string,
): Promise<string> {
  const failures: string[] = [];
  for (const entry of entries) {
    try {
      await run(entry);
    } catch (err) {
      failures.push(`"${label(entry)}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const done = entries.length - failures.length;
  if (failures.length === 0) return `Đã ${verb} ${done} mục.`;
  const detail = `Không thành công ${failures.length} mục: ${failures.join("; ")}`;
  if (done === 0) throw new Error(detail);
  return `Đã ${verb} ${done}/${entries.length} mục. ${detail}`;
}
