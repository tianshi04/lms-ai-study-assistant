import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  annotateContentDuplicates,
  applyAnswerKeyEntries,
  buildExtractionChunks,
  findUncoveredQuestionSpans,
  getReferenceTail,
  mergeAndDeduplicateChunkItems,
  type ParsedBlockInput,
  type QuestionDraftItem,
  type QuestionTypeValue,
  validateQuestionDraft,
} from "./question_import_schema.ts";

function makeDraft(overrides: Partial<QuestionDraftItem> = {}): QuestionDraftItem {
  return {
    tempId: "t-1",
    chunkIndex: 0,
    sourceQuestionNumber: 1,
    text: "Kỹ thuật Prompt Engineering nào yêu cầu cung cấp vài ví dụ mẫu trước khi hỏi?",
    questionType: "SINGLE_CHOICE",
    difficulty: "MEDIUM",
    topic: "Prompt Engineering",
    explanation: "",
    options: [
      { optionText: "Zero-shot", isCorrect: false },
      { optionText: "Few-shot", isCorrect: true },
      { optionText: "Chain-of-Thought", isCorrect: false },
    ],
    confidence: "HIGH",
    warnings: [],
    sourceRef: "Đoạn 1",
    sourceBlockIds: [1, 2, 3, 4],
    selected: true,
    validationErrors: [],
    duplicateWarning: null,
    ...overrides,
  };
}

describe("getReferenceTail", () => {
  it("gives early chunks the closing answer key but never repeats a chunk's own blocks", () => {
    const blocks: ParsedBlockInput[] = Array.from({ length: 100 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `Đoạn ${i + 1}`,
      sectionHeading: "",
      text: i === 99 ? "Đáp án: 1A 2B 3C" : `Nội dung ${i + 1} ${"x".repeat(90)}`,
      blockKind: "PARAGRAPH",
    }));
    const chunks = buildExtractionChunks("docx", blocks);
    const firstTail = getReferenceTail(blocks, chunks[0]);
    assert.equal(firstTail.at(-1)?.text, "Đáp án: 1A 2B 3C");
    assert.ok(firstTail.reduce((sum, b) => sum + b.text.length, 0) <= 2_000);
    assert.deepEqual(getReferenceTail(blocks, chunks[chunks.length - 1]), []);
  });
});

describe("buildExtractionChunks (2-Lane Unified Overlapping Sliding Window)", () => {
  it("keeps compact 10-question linear docs (<= 4k chars) in a single pass", () => {
    const blocks: ParsedBlockInput[] = Array.from({ length: 50 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `Đoạn ${i + 1}`,
      sectionHeading: "Phần 1",
      text: `Câu ${Math.floor(i / 5) + 1} [Kiến thức nền]: Nội dung đoạn số ${i + 1} về Prompt Engineering.`,
      blockKind: "PARAGRAPH",
    }));

    const chunks = buildExtractionChunks("docx", blocks);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].blocks.length, 50);
  });

  it("slices large unnumbered linear docs (> 4k chars) with 6-block overlap", () => {
    const blocks: ParsedBlockInput[] = Array.from({ length: 90 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `Đoạn ${i + 1}`,
      sectionHeading: "",
      text: `• [Q#${String(i + 1).padStart(2, "0")}] Nội dung câu hỏi chuyên sâu về AI & LLM ${"x".repeat(220)}`,
      blockKind: "PARAGRAPH",
    }));

    const chunks = buildExtractionChunks("docx", blocks);
    assert.ok(chunks.length >= 3);
    for (let i = 1; i < chunks.length; i += 1) {
      const prevIds = new Set(chunks[i - 1].blockIds);
      const overlap = chunks[i].blockIds.filter((id) => prevIds.has(id));
      assert.equal(overlap.length, 6);
    }
  });

  it("slices 5-page scanned PDF Vision lane into overlapping 3-page batches (overlap = 1)", () => {
    const pages: ParsedBlockInput[] = Array.from({ length: 5 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `Trang ${i + 1} (Scan)`,
      sectionHeading: "",
      text: "Trang ảnh scan đề thi",
      blockKind: "IMAGE_PAGE",
      imageDataUri: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    }));

    const chunks = buildExtractionChunks("pdf_scan", pages);
    assert.equal(chunks.length, 2);
    assert.deepEqual(chunks[0].blockIds, [1, 2, 3]);
    assert.deepEqual(chunks[1].blockIds, [3, 4, 5]);
  });

  it("handles boundary sizes cleanly: empty, single huge block, exact caps, large blocks", () => {
    assert.deepEqual(buildExtractionChunks("docx", []), []);

    const hugeBlock: ParsedBlockInput[] = [
      {
        blockId: 1,
        sourceRef: "Đoạn 1",
        sectionHeading: "",
        text: "A".repeat(16_000),
        blockKind: "PARAGRAPH",
      },
    ];
    const hugeChunks = buildExtractionChunks("docx", hugeBlock);
    assert.equal(hugeChunks.length, 1);
    assert.deepEqual(hugeChunks[0].blockIds, [1]);

    // Vision exact cap: 3 pages = 1 chunk; 4 pages = 2 chunks
    const makeVision = (n: number): ParsedBlockInput[] =>
      Array.from({ length: n }, (_, i) => ({
        blockId: i + 1,
        sourceRef: `Trang ${i + 1}`,
        sectionHeading: "",
        text: "img",
        blockKind: "IMAGE_PAGE",
        imageDataUri: "data:image/jpeg;base64,/9j/4AAQ==",
      }));
    assert.equal(buildExtractionChunks("pdf_scan", makeVision(3)).length, 1);
    assert.equal(buildExtractionChunks("pdf_scan", makeVision(4)).length, 2);

    // Tabular exact cap: 10 rows = 1 chunk; 11 rows = 2 chunks
    const makeRows = (n: number): ParsedBlockInput[] =>
      Array.from({ length: n }, (_, i) => ({
        blockId: i + 1,
        sourceRef: `Dòng ${i + 2}`,
        sectionHeading: "",
        text: `Q${i + 1} | A | B`,
        blockKind: "TABLE_ROW",
      }));
    assert.equal(buildExtractionChunks("xlsx", makeRows(10)).length, 1);
    assert.equal(buildExtractionChunks("xlsx", makeRows(11)).length, 2);

    // Large blocks (~1.4k chars each -> 4 blocks/window): overlap clamps to floor(4/2)=2 so step=2
    const largeBlocks: ParsedBlockInput[] = Array.from({ length: 10 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `Đoạn ${i + 1}`,
      sectionHeading: "",
      text: `Block ${i + 1} ${"y".repeat(1400)}`,
      blockKind: "PARAGRAPH",
    }));
    const largeChunks = buildExtractionChunks("docx", largeBlocks);
    assert.ok(largeChunks.length <= 5);
  });
});

describe("mergeAndDeduplicateChunkItems (3-Tier Boundary Deduplication)", () => {
  it("keeps the more complete version when adjacent chunks overlap", () => {
    const incomplete = makeDraft({
      tempId: "c0-q1",
      chunkIndex: 0,
      sourceBlockIds: [28, 29, 30],
      options: [
        { optionText: "Zero-shot", isCorrect: false },
        { optionText: "Few-shot", isCorrect: false },
      ],
      explanation: "",
    });
    const complete = makeDraft({
      tempId: "c1-q1",
      chunkIndex: 1,
      sourceBlockIds: [28, 29, 30, 31],
      options: [
        { optionText: "Zero-shot", isCorrect: false },
        { optionText: "Few-shot", isCorrect: true },
        { optionText: "Chain-of-Thought", isCorrect: false },
      ],
      explanation: "Few-shot cung cấp 1 vài ví dụ mẫu.",
    });

    const { merged, removedOverlapCount } = mergeAndDeduplicateChunkItems([incomplete, complete]);
    assert.equal(merged.length, 1);
    assert.equal(removedOverlapCount, 1);
    assert.equal(merged[0].tempId, "c1-q1");
  });

  it("deduplicates dense scanned PDF overlap page with 6+ questions cleanly", () => {
    const prompts = [
      "Thuật toán tìm kiếm nhị phân có độ phức tạp thời gian trung bình là bao nhiêu?",
      "Trong học máy có giám sát, hiện tượng overfitting xảy ra khi nào?",
      "Cấu trúc dữ liệu hàng đợi ưu tiên (Priority Queue) thường cài đặt bằng gì?",
      "Chuẩn hóa Batch Normalization giúp giải quyết vấn đề gì khi huấn luyện mạng sâu?",
      "Giao thức HTTP/2 cải thiện hiệu năng truyền tải so với HTTP/1.1 nhờ cơ chế nào?",
      "Trong PostgreSQL, chỉ mục B-Tree phù hợp nhất cho loại truy vấn nào?",
    ];
    const chunk0Items = prompts.map((text, i) =>
      makeDraft({
        tempId: `c0-q${i + 1}`,
        chunkIndex: 0,
        sourceQuestionNumber: i + 1,
        text,
        sourceBlockIds: [3],
      }),
    );
    const chunk1Items = prompts.map((text, i) =>
      makeDraft({
        tempId: `c1-q${i + 1}`,
        chunkIndex: 1,
        sourceQuestionNumber: i + 1,
        text,
        sourceBlockIds: [3],
      }),
    );

    const { merged, removedOverlapCount } = mergeAndDeduplicateChunkItems([
      ...chunk0Items,
      ...chunk1Items,
    ]);
    assert.equal(merged.length, 6);
    assert.equal(removedOverlapCount, 6);
  });

  it("deduplicates gap-recovery span items even when chunkIndex > existing + 1", () => {
    const chunk0 = makeDraft({
      tempId: "c0-q1",
      chunkIndex: 0,
      sourceBlockIds: [10, 11, 12],
      text: "Câu hỏi nằm ngay biên vùng bù sót của tài liệu dài?",
    });
    const recovery = makeDraft({
      tempId: "rec-q1",
      chunkIndex: 5,
      sourceBlockIds: [11, 12],
      text: "Câu hỏi nằm ngay biên vùng bù sót của tài liệu dài?",
    });

    const { merged, removedOverlapCount } = mergeAndDeduplicateChunkItems([chunk0, recovery]);
    assert.equal(merged.length, 1);
    assert.equal(removedOverlapCount, 1);
  });
});

describe("questions without options and unsupported types", () => {
  const first = makeDraft({
    text: "Trong ngôn ngữ Python, từ khóa dùng để định nghĩa một hàm là ____.",
    options: [],
    sourceBlockIds: [10],
  });

  it("keeps similarly worded questions from adjacent chunks when neither has options", () => {
    const other = makeDraft({
      tempId: "t-2",
      chunkIndex: 1,
      text: "Trong ngôn ngữ Python, từ khóa dùng để định nghĩa một lớp là ____.",
      options: [],
      sourceBlockIds: [11],
    });
    assert.equal(mergeAndDeduplicateChunkItems([first, other]).merged.length, 2);

    const same = { ...first, tempId: "t-3", chunkIndex: 1, sourceBlockIds: [12] };
    assert.equal(mergeAndDeduplicateChunkItems([first, same]).merged.length, 1);
  });

  it("reports a stored question whose type is no longer supported", () => {
    const legacy = makeDraft({ questionType: "FILL_IN_BLANK" as QuestionTypeValue });
    assert.ok(validateQuestionDraft(legacy).some((e) => e.includes("không còn được hỗ trợ")));
    assert.deepEqual(validateQuestionDraft(makeDraft()), []);
  });
});

describe("applyAnswerKeyEntries (Cross-Chunk LLM Trailing Answer-Key Resolution)", () => {
  it("backfills single-choice, upgrades multi-choice, and upgrades LOW confidence", () => {
    const drafts: QuestionDraftItem[] = [
      makeDraft({
        tempId: "q1",
        sourceQuestionNumber: 1,
        questionType: "SINGLE_CHOICE",
        confidence: "LOW",
        warnings: ["Chưa xác định được đáp án đúng từ tài liệu."],
        options: [
          { optionText: "Đáp án A", isCorrect: false },
          { optionText: "Đáp án B", isCorrect: false },
          { optionText: "Đáp án C", isCorrect: false },
        ],
      }),
      makeDraft({
        tempId: "q2",
        sourceQuestionNumber: 2,
        questionType: "SINGLE_CHOICE",
        confidence: "LOW",
        warnings: ["Chưa xác định được đáp án đúng từ tài liệu."],
        options: [
          { optionText: "Ý 1", isCorrect: false },
          { optionText: "Ý 2", isCorrect: false },
          { optionText: "Ý 3", isCorrect: false },
        ],
      }),
    ];

    const resolved = applyAnswerKeyEntries(drafts, [
      { questionNumber: 1, correctAnswers: ["b."] },
      { questionNumber: 2, correctAnswers: ["(A)", "c"] },
    ]);

    assert.equal(resolved[0].options[1].isCorrect, true);
    assert.equal(resolved[0].confidence, "MEDIUM");
    assert.equal(resolved[0].warnings.length, 0);

    assert.equal(resolved[1].questionType, "MULTIPLE_CHOICE");
    assert.equal(resolved[1].options[0].isCorrect, true);
    assert.equal(resolved[1].options[2].isCorrect, true);
  });

  it("handles TRUE_FALSE ('F' vs option F), questions without options, numeric exact match, and preserves existing answers", () => {
    const drafts: QuestionDraftItem[] = [
      makeDraft({
        tempId: "tf-1",
        sourceQuestionNumber: 1,
        questionType: "TRUE_FALSE",
        options: [
          { optionText: "Đúng", isCorrect: false },
          { optionText: "Sai", isCorrect: false },
        ],
      }),
      makeDraft({
        tempId: "no-options-2",
        sourceQuestionNumber: 2,
        questionType: "SINGLE_CHOICE",
        confidence: "LOW",
        options: [],
      }),
      makeDraft({
        tempId: "num-3",
        sourceQuestionNumber: 3,
        questionType: "SINGLE_CHOICE",
        options: [
          { optionText: "1", isCorrect: false },
          { optionText: "10", isCorrect: false },
          { optionText: "100", isCorrect: false },
        ],
      }),
      makeDraft({
        tempId: "already-4",
        sourceQuestionNumber: 4,
        questionType: "SINGLE_CHOICE",
        options: [
          { optionText: "Đúng sẵn", isCorrect: true },
          { optionText: "Sai", isCorrect: false },
        ],
      }),
    ];

    const resolved = applyAnswerKeyEntries(drafts, [
      { questionNumber: 1, correctAnswers: ["F"] },
      { questionNumber: 2, correctAnswers: ["Backpropagation"] },
      { questionNumber: 3, correctAnswers: ["1"] },
      { questionNumber: 4, correctAnswers: ["B"] },
    ]);

    // TRUE_FALSE: "F" maps to "Sai", NOT index 5
    assert.equal(resolved[0].options[0].isCorrect, false);
    assert.equal(resolved[0].options[1].isCorrect, true);

    // A question without options is left for the instructor to complete
    assert.deepEqual(resolved[1], drafts[1]);

    // Numeric "1" does NOT falsely match "10" or "100"
    assert.equal(resolved[2].questionType, "SINGLE_CHOICE");
    assert.equal(resolved[2].options[0].isCorrect, true);
    assert.equal(resolved[2].options[1].isCorrect, false);
    assert.equal(resolved[2].options[2].isCorrect, false);

    // Existing correct answer is NOT overwritten
    assert.equal(resolved[3].options[0].isCorrect, true);
    assert.equal(resolved[3].options[1].isCorrect, false);
  });
});

describe("findUncoveredQuestionSpans & annotateContentDuplicates", () => {
  it("detects uncovered middle spans (>= 6 non-heading blocks & >= 200 chars) and respects maxSpans", () => {
    const blocks: ParsedBlockInput[] = Array.from({ length: 40 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `Đoạn ${i + 1}`,
      sectionHeading: "",
      text: `Nội dung đoạn ${i + 1} đủ dài để vượt ngưỡng 200 ký tự khi ghép chuỗi nhiều đoạn liên tiếp.`,
      blockKind: "PARAGRAPH",
    }));

    // Leave 3 distinct uncovered gaps of 7 blocks each: [2..8], [12..18], [22..28]
    const covered = new Set<number>([
      1, 9, 10, 11, 19, 20, 21, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
    ]);
    const spans = findUncoveredQuestionSpans(blocks, covered, 2);
    assert.equal(spans.length, 2);
    assert.equal(spans[0].blockIds[0], 1); // 1-block margin before block 2
    assert.equal(spans[0].blockIds[spans[0].blockIds.length - 1], 9); // 1-block margin after block 8

    // Headings-only or < 6 blocks gap should be ignored
    const headingBlocks: ParsedBlockInput[] = Array.from({ length: 10 }, (_, i) => ({
      blockId: i + 1,
      sourceRef: `H ${i + 1}`,
      sectionHeading: "Mục",
      text: "Tiêu đề chương rất dài ".repeat(5),
      blockKind: "HEADING",
    }));
    assert.equal(findUncoveredQuestionSpans(headingBlocks, new Set()).length, 0);
  });

  it("flags in-document duplicates and existing-bank duplicates without deleting", () => {
    const q1 = makeDraft({ tempId: "a", text: "Transformer sử dụng cơ chế nào là cốt lõi?" });
    const q2 = makeDraft({ tempId: "b", text: "Transformer sử dụng cơ chế nào là cốt lõi?" });
    const q3 = makeDraft({
      tempId: "c",
      text: "PostgreSQL pgvector dùng để lưu trữ loại dữ liệu nào?",
    });

    const annotated = annotateContentDuplicates(
      [q1, q2, q3],
      ["PostgreSQL pgvector dùng để lưu trữ loại dữ liệu nào?"],
    );
    assert.equal(annotated.length, 3);
    assert.equal(annotated[0].duplicateWarning, null);
    assert.ok(annotated[1].duplicateWarning?.includes("#1"));
    assert.ok(annotated[2].duplicateWarning?.includes("khóa học này"));
  });
});
