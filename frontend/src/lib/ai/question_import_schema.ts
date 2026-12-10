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

export const ExtractedQuestionSchema = z.object({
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
});

export type ExtractedQuestion = z.infer<typeof ExtractedQuestionSchema>;

export interface ParsedBlockInput {
  blockId: number;
  sourceRef: string;
  sectionHeading: string;
  text: string;
  blockKind: string;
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
      retried: number;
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
// Output-Bound Logical Chunker (handles arbitrary ultra-long documents)
// ---------------------------------------------------------------------------

const QUESTION_START_RE =
  /^\s*(?:\*{0,2})(?:câu|cau|question|bài|bai|q)\s*\d+\s*[:.)-]|^\s*\d+\s*[.)]\s+\S/i;

const TABULAR_ROWS_PER_CHUNK = 20;
const LINEAR_QUESTIONS_PER_CHUNK = 15;
const LINEAR_MAX_CHARS_PER_CHUNK = 7500;
const FALLBACK_BLOCKS_PER_CHUNK = 30;
const FALLBACK_OVERLAP_BLOCKS = 2;

export function buildExtractionChunks(
  detectedFormat: string,
  blocks: ParsedBlockInput[],
): ExtractionChunkPlan[] {
  if (blocks.length === 0) return [];

  if (detectedFormat === "xlsx" || detectedFormat === "csv") {
    const dataBlocks = blocks.filter((b) => b.blockKind !== "HEADING");
    const chunks: ExtractionChunkPlan[] = [];
    for (let i = 0; i < dataBlocks.length; i += TABULAR_ROWS_PER_CHUNK) {
      const slice = dataBlocks.slice(i, i + TABULAR_ROWS_PER_CHUNK);
      const firstRef = slice[0]?.sourceRef ?? `Dòng ${i + 1}`;
      const lastRef = slice[slice.length - 1]?.sourceRef ?? `Dòng ${i + slice.length}`;
      const sectionHeading = slice.find((b) => b.sectionHeading)?.sectionHeading ?? "";
      chunks.push({
        chunkIndex: chunks.length,
        label: `${firstRef} → ${lastRef}`,
        sectionHeading,
        blockIds: slice.map((b) => b.blockId),
        blocks: slice,
      });
    }
    return chunks;
  }

  // Linear document (docx / pdf): try grouping by explicit question boundaries first
  const questionGroups: ParsedBlockInput[][] = [];
  let currentGroup: ParsedBlockInput[] = [];
  let explicitQuestionStarts = 0;

  for (const block of blocks) {
    if (block.blockKind === "HEADING") {
      if (currentGroup.length > 0) {
        questionGroups.push(currentGroup);
        currentGroup = [];
      }
      currentGroup.push(block);
      continue;
    }

    if (QUESTION_START_RE.test(block.text)) {
      explicitQuestionStarts += 1;
      if (currentGroup.length > 0 && currentGroup.some((b) => b.blockKind !== "HEADING")) {
        questionGroups.push(currentGroup);
        currentGroup = [];
      }
    }
    currentGroup.push(block);
  }
  if (currentGroup.length > 0) {
    questionGroups.push(currentGroup);
  }

  if (explicitQuestionStarts >= 2) {
    const chunks: ExtractionChunkPlan[] = [];
    let buffer: ParsedBlockInput[] = [];
    let groupCount = 0;
    let charCount = 0;

    const flush = () => {
      if (buffer.length === 0) return;
      const firstRef = buffer[0].sourceRef;
      const lastRef = buffer[buffer.length - 1].sourceRef;
      const sectionHeading = buffer.find((b) => b.sectionHeading)?.sectionHeading ?? "";
      chunks.push({
        chunkIndex: chunks.length,
        label: `${firstRef} → ${lastRef}`,
        sectionHeading,
        blockIds: buffer.map((b) => b.blockId),
        blocks: buffer,
      });
      buffer = [];
      groupCount = 0;
      charCount = 0;
    };

    for (const group of questionGroups) {
      const groupChars = group.reduce((sum, b) => sum + b.text.length, 0);
      if (
        buffer.length > 0 &&
        (groupCount >= LINEAR_QUESTIONS_PER_CHUNK ||
          charCount + groupChars > LINEAR_MAX_CHARS_PER_CHUNK)
      ) {
        flush();
      }
      buffer.push(...group);
      groupCount += 1;
      charCount += groupChars;
    }
    flush();
    return chunks;
  }

  // Fallback for unnumbered documents: paragraph chunks with 2-block overlap (deduped via 3-tier dedup)
  const chunks: ExtractionChunkPlan[] = [];
  let start = 0;
  while (start < blocks.length) {
    let end = start;
    let chars = 0;
    while (
      end < blocks.length &&
      end - start < FALLBACK_BLOCKS_PER_CHUNK &&
      (chars === 0 || chars + blocks[end].text.length <= LINEAR_MAX_CHARS_PER_CHUNK)
    ) {
      chars += blocks[end].text.length;
      end += 1;
    }
    const slice = blocks.slice(start, end);
    const firstRef = slice[0].sourceRef;
    const lastRef = slice[slice.length - 1].sourceRef;
    const sectionHeading = slice.find((b) => b.sectionHeading)?.sectionHeading ?? "";
    chunks.push({
      chunkIndex: chunks.length,
      label: `${firstRef} → ${lastRef}`,
      sectionHeading,
      blockIds: slice.map((b) => b.blockId),
      blocks: slice,
    });
    if (end >= blocks.length) break;
    start = Math.max(start + 1, end - FALLBACK_OVERLAP_BLOCKS);
  }
  return chunks;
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
  const BOUNDARY_WINDOW = 4;

  for (const candidate of items) {
    let matchedIdx = -1;
    const windowStart = Math.max(0, result.length - BOUNDARY_WINDOW);
    for (let i = windowStart; i < result.length; i += 1) {
      const existing = result[i];
      if (Math.abs(candidate.chunkIndex - existing.chunkIndex) <= 1) {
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
