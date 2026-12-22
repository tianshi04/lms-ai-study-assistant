import { z } from "zod";

export const QUESTION_TYPES = [
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
  "FILL_IN_BLANK",
] as const;
export type QuestionTypeValue = (typeof QUESTION_TYPES)[number];

export const QUESTION_DIFFICULTIES = ["EASY", "MEDIUM", "HARD"] as const;
export type QuestionDifficultyValue = (typeof QUESTION_DIFFICULTIES)[number];

export const CONFIDENCE_LEVELS = ["HIGH", "MEDIUM", "LOW"] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const ExtractedOptionSchema = z.object({
  optionText: z.string().describe("Nội dung lựa chọn đáp án (đã bỏ ký hiệu A., B., C., D. ở đầu)."),
  isCorrect: z
    .boolean()
    .describe(
      "True CHỈ KHI có dấu hiệu rõ ràng là đáp án đúng trong tài liệu (in đậm, gạch chân, màu nổi, highlight, cột đáp án, hoặc bảng đáp án). KHÔNG tự đoán bừa.",
    ),
});

export const AnswerKeyEntrySchema = z.object({
  questionNumber: z
    .number()
    .int()
    .positive()
    .describe("Số thứ tự câu hỏi trong bảng đáp án cuối đề (ví dụ: 1, 2, 3...)."),
  correctAnswers: z
    .array(z.string().min(1))
    .min(1)
    .describe(
      "Danh sách ký hiệu hoặc nội dung đáp án đúng (ví dụ: ['A'], ['A', 'C'], hoặc ['Đúng']).",
    ),
});

export type AnswerKeyEntry = z.infer<typeof AnswerKeyEntrySchema>;

export const ExtractedQuestionSchema = z.object({
  sourceQuestionNumber: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .describe(
      "Số thứ tự gốc của câu hỏi trong tài liệu nếu có (ví dụ: 1, 2, 10); null nếu không đánh số.",
    ),
  questionType: z.enum(QUESTION_TYPES).describe("Loại câu hỏi."),
  difficulty: z
    .enum(QUESTION_DIFFICULTIES)
    .describe("Mức độ khó ước lượng: EASY, MEDIUM, hoặc HARD."),
  text: z.string().min(1).describe("Nội dung câu hỏi (đã bỏ tiền tố số thứ tự như 'Câu 1:')."),
  explanation: z
    .string()
    .describe("Giải thích đáp án nếu có trong tài liệu; nếu không có thì để chuỗi rỗng."),
  topic: z
    .string()
    .describe("Chủ đề / chương mục của câu hỏi (ưu tiên lấy từ tiêu đề chương đang đứng)."),
  options: z.array(ExtractedOptionSchema).describe("Danh sách các lựa chọn đáp án."),
  confidence: z
    .enum(CONFIDENCE_LEVELS)
    .describe(
      "Mức độ chắc chắn: HIGH nếu rõ ràng, MEDIUM nếu suy luận nhẹ, LOW nếu thiếu đáp án hoặc mơ hồ.",
    ),
  warnings: z
    .array(z.string())
    .describe(
      "Danh sách cảnh báo tiếng Việt ngắn gọn nếu thiếu đáp án đúng, nhắc tới hình ảnh không có trong text, hoặc dữ liệu bất thường.",
    ),
  sourceBlockIds: z
    .array(z.number().int())
    .describe(
      "Danh sách block_id (số nguyên đứng sau # trong [#12]) mà câu hỏi này được trích xuất từ đó.",
    ),
  sourceRef: z
    .string()
    .describe("Vị trí tham chiếu ngắn gọn trong file gốc, ví dụ 'Đoạn 12' hoặc 'Dòng 5 (CauHoi)'."),
});

export const ChunkExtractionResultSchema = z.object({
  questions: z.array(ExtractedQuestionSchema),
  answerKeyEntries: z
    .array(AnswerKeyEntrySchema)
    .optional()
    .default([])
    .describe(
      "Nếu phần tài liệu này có chứa Bảng đáp án tổng hợp cho các câu hỏi (ở cuối đề hoặc bảng riêng), trích xuất danh sách (questionNumber -> correctAnswers) vào đây.",
    ),
});

export type ExtractedQuestion = z.infer<typeof ExtractedQuestionSchema>;

export interface ParsedBlockInput {
  blockId: number;
  sourceRef: string;
  sectionHeading: string;
  text: string;
  blockKind: string;
  imageDataUri?: string;
}

export interface QuestionDraftItem extends ExtractedQuestion {
  tempId: string;
  chunkIndex: number;
  selected: boolean;
  validationErrors: string[];
  duplicateWarning: string | null;
}

export interface ExtractionChunkPlan {
  chunkIndex: number;
  label: string;
  sectionHeading: string;
  blockIds: number[];
  blocks: ParsedBlockInput[];
}

export type ExtractionStreamEvent =
  | {
      type: "plan";
      totalChunks: number;
      chunks: Array<{ chunkIndex: number; label: string; blockCount: number }>;
    }
  | {
      type: "chunk_start";
      chunkIndex: number;
      label: string;
    }
  | {
      type: "chunk_done";
      chunkIndex: number;
      label: string;
      questions: ExtractedQuestion[];
      answerKeyEntries?: AnswerKeyEntry[];
      retried: number;
      isRecovery?: boolean;
    }
  | {
      type: "chunk_error";
      chunkIndex: number;
      label: string;
      error: string;
      blocks: ParsedBlockInput[];
    }
  | {
      type: "complete";
      totalChunks: number;
      succeededChunks: number;
      failedChunks: number;
    };

// ---------------------------------------------------------------------------
// Unified Regex-Free Overlapping Sliding-Window Chunker (All Lanes: Text, Table, Vision)
// ---------------------------------------------------------------------------

// Extraction time is dominated by output length, so chunks stay small and run in parallel.
export const TABULAR_ROWS_PER_CHUNK = 10;
const SINGLE_PASS_MAX_CHARS = 4_000;
const LINEAR_WINDOW_MAX_BLOCKS = 30;
const LINEAR_WINDOW_MAX_CHARS = 6_000;
const LINEAR_WINDOW_OVERLAP_BLOCKS = 6;
const VISION_PAGES_PER_CHUNK = 3;
const VISION_OVERLAP_PAGES = 1;
const REFERENCE_TAIL_MAX_CHARS = 2_000;

function sliceOverlappingWindows(
  blocks: ParsedBlockInput[],
  maxBlocks: number,
  maxChars: number,
  overlapBlocks: number,
  defaultPrefix: string,
): ExtractionChunkPlan[] {
  const chunks: ExtractionChunkPlan[] = [];
  let start = 0;
  while (start < blocks.length) {
    let end = start;
    let chars = 0;
    while (
      end < blocks.length &&
      end - start < maxBlocks &&
      (chars === 0 || maxChars <= 0 || chars + blocks[end].text.length <= maxChars)
    ) {
      chars += blocks[end].text.length;
      end += 1;
    }
    const slice = blocks.slice(start, end);
    const firstRef = slice[0]?.sourceRef ?? `${defaultPrefix} ${start + 1}`;
    const lastRef = slice[slice.length - 1]?.sourceRef ?? `${defaultPrefix} ${end}`;
    const sectionHeading = slice.find((b) => b.sectionHeading)?.sectionHeading ?? "";
    chunks.push({
      chunkIndex: chunks.length,
      label: slice.length === 1 ? firstRef : `${firstRef} → ${lastRef}`,
      sectionHeading,
      blockIds: slice.map((b) => b.blockId),
      blocks: slice,
    });
    if (end >= blocks.length) break;
    const effectiveOverlap = Math.min(overlapBlocks, Math.floor((end - start) / 2));
    start = Math.max(start + 1, end - effectiveOverlap);
  }
  return chunks;
}

export function buildExtractionChunks(
  detectedFormat: string,
  blocks: ParsedBlockInput[],
): ExtractionChunkPlan[] {
  if (blocks.length === 0) return [];

  // Lane 2 (Vision): Image or Scanned PDF pages -> W=3 pages, Overlap=1 page
  if (
    detectedFormat === "image" ||
    detectedFormat === "pdf_scan" ||
    blocks.every((b) => b.blockKind === "IMAGE_PAGE")
  ) {
    return sliceOverlappingWindows(
      blocks,
      VISION_PAGES_PER_CHUNK,
      0,
      VISION_OVERLAP_PAGES,
      "Trang",
    );
  }

  // Lane 1b (Tabular): Excel / CSV rows -> W=10 rows, Overlap=0
  if (detectedFormat === "xlsx" || detectedFormat === "csv") {
    const dataBlocks = blocks.filter((b) => b.blockKind !== "HEADING");
    return sliceOverlappingWindows(dataBlocks, TABULAR_ROWS_PER_CHUNK, 0, 0, "Dòng");
  }

  // Lane 1a (Linear Text: DOCX / PDF): Single-pass if compact (<= 4k chars),
  // otherwise uniform overlapping sliding window (W=6k chars / 30 blocks, Overlap=6 blocks)
  const totalLinearChars = blocks.reduce((sum, b) => sum + b.text.length, 0);
  if (totalLinearChars <= SINGLE_PASS_MAX_CHARS) {
    const firstRef = blocks[0].sourceRef;
    const lastRef = blocks[blocks.length - 1].sourceRef;
    const sectionHeading = blocks.find((b) => b.sectionHeading)?.sectionHeading ?? "";
    return [
      {
        chunkIndex: 0,
        label: blocks.length === 1 ? firstRef : `${firstRef} → ${lastRef}`,
        sectionHeading,
        blockIds: blocks.map((b) => b.blockId),
        blocks,
      },
    ];
  }

  return sliceOverlappingWindows(
    blocks,
    LINEAR_WINDOW_MAX_BLOCKS,
    LINEAR_WINDOW_MAX_CHARS,
    LINEAR_WINDOW_OVERLAP_BLOCKS,
    "Đoạn",
  );
}

/**
 * Closing blocks of a linear document that `chunk` does not contain. Answer keys usually sit there,
 * so every chunk gets them as read-only context to resolve its own answers.
 */
export function getReferenceTail(
  blocks: ParsedBlockInput[],
  chunk: ExtractionChunkPlan,
): ParsedBlockInput[] {
  const ownIds = new Set(chunk.blockIds);
  const tail: ParsedBlockInput[] = [];
  let chars = 0;
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i];
    chars += block.text.length;
    if (chars > REFERENCE_TAIL_MAX_CHARS || ownIds.has(block.blockId)) break;
    tail.unshift(block);
  }
  return tail;
}

/**
 * Regex-free Coverage Audit for large multi-chunk linear documents: detects contiguous uncovered
 * spans (>= 6 non-heading blocks & >= 200 chars) so the route can run a targeted gap-recovery pass.
 */
export function findUncoveredQuestionSpans(
  blocks: ParsedBlockInput[],
  coveredBlockIds: ReadonlySet<number>,
  maxSpans = 2,
): ExtractionChunkPlan[] {
  const spans: ExtractionChunkPlan[] = [];
  let runStart = -1;

  const commitRun = (startIdx: number, endIdxExclusive: number) => {
    const slice = blocks.slice(startIdx, endIdxExclusive);
    const nonHeading = slice.filter((b) => b.blockKind !== "HEADING");
    const totalChars = nonHeading.reduce((sum, b) => sum + b.text.length, 0);
    if (nonHeading.length < 6 || totalChars < 200) return;

    const paddedStart = Math.max(0, startIdx - 1);
    const paddedEnd = Math.min(blocks.length, endIdxExclusive + 1);
    const paddedSlice = blocks.slice(paddedStart, paddedEnd);
    const firstRef = paddedSlice[0]?.sourceRef ?? `Đoạn ${paddedStart + 1}`;
    const lastRef = paddedSlice[paddedSlice.length - 1]?.sourceRef ?? `Đoạn ${paddedEnd}`;
    const sectionHeading = paddedSlice.find((b) => b.sectionHeading)?.sectionHeading ?? "";
    spans.push({
      chunkIndex: spans.length,
      label: `Bù vùng sót (${firstRef} → ${lastRef})`,
      sectionHeading,
      blockIds: paddedSlice.map((b) => b.blockId),
      blocks: paddedSlice,
    });
  };

  for (let i = 0; i < blocks.length; i += 1) {
    const isCovered = coveredBlockIds.has(blocks[i].blockId);
    if (!isCovered) {
      if (runStart === -1) runStart = i;
    } else if (runStart !== -1) {
      commitRun(runStart, i);
      runStart = -1;
      if (spans.length >= maxSpans) break;
    }
  }
  if (runStart !== -1 && spans.length < maxSpans) {
    commitRun(runStart, blocks.length);
  }
  return spans;
}

const OPTION_LETTER_INDEX: Record<string, number> = {
  A: 0,
  B: 1,
  C: 2,
  D: 3,
  E: 4,
  F: 5,
};

const TRUE_TOKENS = new Set(["T", "TRUE", "ĐÚNG", "DUNG", "Đ"]);
const FALSE_TOKENS = new Set(["F", "FALSE", "SAI", "S"]);

function normalizeAnswerTarget(raw: string): string {
  return raw
    .trim()
    .replace(/^[\s([{"'`]+|[\s)\]}"'`.,:;!?]+$/g, "")
    .trim()
    .toUpperCase();
}

/**
 * Applies LLM-extracted trailing answer-key entries back onto any question missing a marked
 * correct answer (works uniformly across Word, PDF, and multi-page scanned PDFs without regex).
 */
export function applyAnswerKeyEntries(
  drafts: QuestionDraftItem[],
  entries: AnswerKeyEntry[],
): QuestionDraftItem[] {
  if (entries.length === 0 || drafts.length === 0) return drafts;
  const answerMap = new Map<number, string[]>();
  for (const entry of entries) {
    answerMap.set(entry.questionNumber, entry.correctAnswers);
  }

  return drafts.map((draft, idx) => {
    const hasCorrect = draft.options.some((o) => o.isCorrect);
    if (hasCorrect) return draft;

    const qNum = draft.sourceQuestionNumber ?? idx + 1;
    const rawAnswers = answerMap.get(qNum);
    if (!rawAnswers || rawAnswers.length === 0) return draft;

    if (draft.questionType === "FILL_IN_BLANK" && draft.options.length === 0) {
      const fillOptions = rawAnswers
        .map((a) => a.trim())
        .filter(Boolean)
        .map((optionText) => ({ optionText, isCorrect: true }));
      if (fillOptions.length === 0) return draft;
      const nextDraft: QuestionDraftItem = {
        ...draft,
        options: fillOptions,
        confidence: draft.confidence === "LOW" ? "MEDIUM" : draft.confidence,
        warnings: draft.warnings.filter(
          (w) => !w.toLowerCase().includes("chưa xác định được đáp án"),
        ),
      };
      const validationErrors = validateQuestionDraft(nextDraft);
      return {
        ...nextDraft,
        validationErrors,
        selected: validationErrors.length === 0,
      };
    }

    if (draft.options.length === 0) return draft;

    const normalizedTargets = rawAnswers.map(normalizeAnswerTarget).filter(Boolean);
    const updatedOptions = draft.options.map((opt, optIdx) => {
      const optNorm = normalizeAnswerTarget(opt.optionText);
      const matched = normalizedTargets.some((target) => {
        if (draft.questionType === "TRUE_FALSE") {
          if (TRUE_TOKENS.has(target)) return TRUE_TOKENS.has(optNorm);
          if (FALSE_TOKENS.has(target)) return FALSE_TOKENS.has(optNorm);
        }
        if (target in OPTION_LETTER_INDEX) {
          return OPTION_LETTER_INDEX[target] === optIdx;
        }
        return optNorm === target;
      });
      return matched ? { ...opt, isCorrect: true } : opt;
    });

    const correctCount = updatedOptions.filter((o) => o.isCorrect).length;
    if (correctCount === 0) return draft;

    const nextType: QuestionTypeValue =
      draft.questionType === "SINGLE_CHOICE" && correctCount > 1
        ? "MULTIPLE_CHOICE"
        : draft.questionType;
    const nextDraft: QuestionDraftItem = {
      ...draft,
      questionType: nextType,
      options: updatedOptions,
      confidence: draft.confidence === "LOW" ? "MEDIUM" : draft.confidence,
      warnings: draft.warnings.filter(
        (w) => !w.toLowerCase().includes("chưa xác định được đáp án"),
      ),
    };
    const validationErrors = validateQuestionDraft(nextDraft);
    return {
      ...nextDraft,
      validationErrors,
      selected: validationErrors.length === 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Deterministic Post-Validation
// ---------------------------------------------------------------------------

export function validateQuestionDraft(q: {
  text: string;
  questionType: QuestionTypeValue;
  difficulty: QuestionDifficultyValue;
  options: Array<{ optionText: string; isCorrect: boolean }>;
}): string[] {
  const errors: string[] = [];
  const trimmedText = q.text.trim();
  if (!trimmedText) {
    errors.push("Nội dung câu hỏi không được để trống.");
  }

  const nonEmptyOptions = q.options.filter((o) => o.optionText.trim().length > 0);
  const correctCount = nonEmptyOptions.filter((o) => o.isCorrect).length;

  if (q.questionType === "SINGLE_CHOICE" || q.questionType === "TRUE_FALSE") {
    if (nonEmptyOptions.length < 2) {
      errors.push("Cần ít nhất 2 lựa chọn đáp án.");
    }
    if (correctCount === 0) {
      errors.push("Chưa có đáp án đúng (vui lòng chọn 1 đáp án).");
    } else if (correctCount > 1) {
      errors.push(`Loại ${q.questionType} chỉ cho phép 1 đáp án đúng (hiện có ${correctCount}).`);
    }
  } else if (q.questionType === "MULTIPLE_CHOICE") {
    if (nonEmptyOptions.length < 2) {
      errors.push("Cần ít nhất 2 lựa chọn đáp án.");
    }
    if (correctCount < 1) {
      errors.push("Cần ít nhất 1 đáp án đúng.");
    }
  } else if (q.questionType === "FILL_IN_BLANK") {
    if (nonEmptyOptions.length < 1) {
      errors.push("Cần ít nhất 1 đáp án mẫu cho câu điền khuyết.");
    }
  }

  // Check duplicate options within the same question
  const seenOpts = new Set<string>();
  for (const opt of nonEmptyOptions) {
    const key = normalizeForComparison(opt.optionText);
    if (key && seenOpts.has(key)) {
      errors.push("Có 2 lựa chọn trùng nội dung trong cùng câu hỏi.");
      break;
    }
    seenOpts.add(key);
  }

  return errors;
}

// ---------------------------------------------------------------------------
// 3-Tier Boundary-Aware Deduplication & Completeness Scoring
// ---------------------------------------------------------------------------

const LEADING_QUESTION_PREFIX_RE =
  /^\s*(?:câu|cau|question|bài|bai|q)\s*\d+\s*[:.)-]\s*|^\s*\d+\s*[.)]\s+/i;

export function normalizeForComparison(raw: string): string {
  return (raw || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(LEADING_QUESTION_PREFIX_RE, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function trigramDiceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) {
    return a === b ? 1 : 0;
  }
  const gramsA = new Map<string, number>();
  for (let i = 0; i <= a.length - 3; i += 1) {
    const g = a.slice(i, i + 3);
    gramsA.set(g, (gramsA.get(g) ?? 0) + 1);
  }
  let intersection = 0;
  let totalB = 0;
  for (let i = 0; i <= b.length - 3; i += 1) {
    const g = b.slice(i, i + 3);
    totalB += 1;
    const count = gramsA.get(g) ?? 0;
    if (count > 0) {
      intersection += 1;
      gramsA.set(g, count - 1);
    }
  }
  const totalA = a.length - 2;
  return (2 * intersection) / (totalA + totalB);
}

function computeCompletenessScore(item: QuestionDraftItem): number {
  let score = 0;
  if (item.validationErrors.length === 0) score += 100;
  if (item.options.some((o) => o.isCorrect)) score += 20;
  score += item.options.filter((o) => o.optionText.trim().length > 0).length * 5;
  if (item.explanation.trim().length > 0) score += 5;
  score += Math.min(item.text.trim().length / 40, 5);
  if (item.confidence === "HIGH") score += 3;
  else if (item.confidence === "MEDIUM") score += 1;
  return score;
}

function isBoundaryOverlapDuplicate(a: QuestionDraftItem, b: QuestionDraftItem): boolean {
  // Tier 1: Exact overlap via Parser sourceBlockIds
  if (a.sourceBlockIds.length > 0 && b.sourceBlockIds.length > 0) {
    const setA = new Set(a.sourceBlockIds);
    const hasSharedBlock = b.sourceBlockIds.some((id) => setA.has(id));
    if (hasSharedBlock) {
      const normA = normalizeForComparison(a.text);
      const normB = normalizeForComparison(b.text);
      if (
        trigramDiceSimilarity(normA, normB) >= 0.6 ||
        normA.startsWith(normB.slice(0, 20)) ||
        normB.startsWith(normA.slice(0, 20))
      ) {
        return true;
      }
    }
  }

  // Tier 2: Dual fingerprint (text similarity >= 0.85 or prefix match + option overlap/subset)
  const normA = normalizeForComparison(a.text);
  const normB = normalizeForComparison(b.text);
  if (!normA || !normB) return false;

  const textSim = trigramDiceSimilarity(normA, normB);
  const isPrefixMatch =
    Math.min(normA.length, normB.length) >= 20 &&
    (normA.startsWith(normB) || normB.startsWith(normA));
  if (textSim < 0.85 && !isPrefixMatch) return false;

  const optsA = new Set(a.options.map((o) => normalizeForComparison(o.optionText)).filter(Boolean));
  const optsB = new Set(b.options.map((o) => normalizeForComparison(o.optionText)).filter(Boolean));
  if (optsA.size === 0 || optsB.size === 0) return true;

  let sharedOpts = 0;
  for (const o of optsA) {
    if (optsB.has(o)) sharedOpts += 1;
  }
  const minOptCount = Math.min(optsA.size, optsB.size);
  return sharedOpts / minOptCount >= 0.5;
}

/**
 * Merges questions from sequential chunks, silently resolving technical boundary overlap
 * duplicates by keeping the higher completeness-score version (never naive keep-first).
 */
export function mergeAndDeduplicateChunkItems(items: QuestionDraftItem[]): {
  merged: QuestionDraftItem[];
  removedOverlapCount: number;
} {
  const result: QuestionDraftItem[] = [];
  let removedOverlapCount = 0;

  for (const candidate of items) {
    let matchedIdx = -1;
    const candIds = new Set(candidate.sourceBlockIds ?? []);
    for (let i = 0; i < result.length; i += 1) {
      const existing = result[i];
      if (candidate.chunkIndex === existing.chunkIndex) continue;
      const isAdjacentChunk = Math.abs(candidate.chunkIndex - existing.chunkIndex) <= 1;
      const sharesSourceBlock =
        candIds.size > 0 && (existing.sourceBlockIds ?? []).some((id) => candIds.has(id));
      if (isAdjacentChunk || sharesSourceBlock) {
        if (isBoundaryOverlapDuplicate(existing, candidate)) {
          matchedIdx = i;
          break;
        }
      }
    }

    if (matchedIdx === -1) {
      result.push(candidate);
    } else {
      removedOverlapCount += 1;
      const existing = result[matchedIdx];
      if (computeCompletenessScore(candidate) > computeCompletenessScore(existing)) {
        result[matchedIdx] = candidate;
      }
    }
  }

  return { merged: result, removedOverlapCount };
}

/**
 * Flags real content duplicates (within the document itself or against existing QuestionBank
 * questions) without auto-deleting so the instructor makes the final call.
 */
export function annotateContentDuplicates(
  items: QuestionDraftItem[],
  existingBankTexts: string[],
): QuestionDraftItem[] {
  const existingSet = new Set(
    existingBankTexts.map((t) => normalizeForComparison(t)).filter((t) => t.length >= 8),
  );
  const seenInDraft = new Map<string, number>();

  return items.map((item, idx) => {
    const key = normalizeForComparison(item.text);
    const optSig = item.options
      .map((o) => normalizeForComparison(o.optionText))
      .filter(Boolean)
      .sort()
      .join("|");
    const compositeKey = `${key}::${optSig}`;

    let duplicateWarning: string | null = null;
    if (key.length >= 8 && existingSet.has(key)) {
      duplicateWarning = "Có thể trùng với câu hỏi đã có trong ngân hàng này.";
    } else if (key.length >= 8 && seenInDraft.has(compositeKey)) {
      const firstIdx = (seenInDraft.get(compositeKey) ?? 0) + 1;
      duplicateWarning = `Trùng nội dung với câu #${firstIdx} trong cùng tệp.`;
    } else if (key.length >= 8) {
      seenInDraft.set(compositeKey, idx);
    }

    return {
      ...item,
      duplicateWarning,
    };
  });
}
