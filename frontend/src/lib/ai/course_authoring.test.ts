import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertSameTitle,
  buildContentPlan,
  buildLearningItemDraft,
  buildQuestionDraft,
  buildQuestionDrafts,
  parseOrderedIds,
  runBatch,
  type PageActionItem,
} from "./course_authoring.ts";

const item = (id: string, title: string, data: Record<string, string>): PageActionItem => ({
  id,
  title,
  data,
});
const banks = [{ id: "b1", title: "Bộ 1", counts: { EASY: 2, MEDIUM: 1, HARD: 0 } }];
const noRefs = { weekIds: new Set<string>(), lessonIds: new Set<string>() };

describe("buildContentPlan", () => {
  it("orders weeks, lessons and items regardless of input order", () => {
    const plan = buildContentPlan(
      [
        item("i1", "Đọc", { kind: "item", parent: "l1", type: "READING", readingMarkdown: "# A" }),
        item("l1", "Bài 1", { kind: "lesson", parent: "w1" }),
        item("w1", "Tuần 1", { kind: "week", summary: "S" }),
      ],
      noRefs,
      banks,
    );
    assert.deepEqual(
      plan.map((s) => s.ref),
      ["w1", "l1", "i1"],
    );
  });

  it("accepts existing parents and rejects missing or wrong-kind parents", () => {
    const lesson = (parent: string) => [item("l1", "Bài", { kind: "lesson", parent })];
    assert.equal(
      buildContentPlan(lesson("week-x"), { ...noRefs, weekIds: new Set(["week-x"]) }, banks).length,
      1,
    );
    assert.throws(() => buildContentPlan(lesson("nope"), noRefs, banks), /tuần cha/);
    assert.throws(
      () => buildContentPlan(lesson("l-x"), { ...noRefs, lessonIds: new Set(["l-x"]) }, banks),
      /tuần cha/,
    );
  });

  it("rejects duplicates, unknown kinds and empty selections", () => {
    const week = item("w", "T", { kind: "week" });
    assert.throws(() => buildContentPlan([week, week], noRefs, banks), /trùng/);
    assert.throws(() => buildContentPlan([item("x", "T", {})], noRefs, banks), /kind/);
    assert.throws(() => buildContentPlan([], noRefs, banks), /Chưa có/);
  });
});

describe("buildLearningItemDraft", () => {
  it("rejects quizzes that ask for more questions than the bank has", () => {
    const quiz = (data: Record<string, string>) =>
      buildLearningItemDraft(item("q", "Quiz", { type: "GRADED_QUIZ", ...data }), banks);
    assert.equal(quiz({ bankId: "b1", easyCount: "2" }).quizEasyCount, 2);
    assert.throws(() => quiz({ bankId: "b1", hardCount: "1" }), /chỉ có 0 câu HARD/);
    assert.throws(() => quiz({ bankId: "zz", easyCount: "1" }), /Không tìm thấy bộ/);
    assert.throws(() => quiz({ bankId: "b1" }), /ít nhất 1 câu/);
  });

  it("hides the last third of lab tests and requires three", () => {
    const lab = (cases: unknown) =>
      buildLearningItemDraft(
        item("l", "Lab", { type: "AUTO_GRADED_LAB", testCasesJson: JSON.stringify(cases) }),
        banks,
      );
    const tc = { input: "1", expected: "1" };
    assert.deepEqual(
      JSON.parse(lab([tc, tc, tc]).testCasesJson ?? "").map(
        (c: { is_hidden: boolean }) => c.is_hidden,
      ),
      [false, false, true],
    );
    assert.throws(() => lab([tc]), /ít nhất 3/);
  });

  it("validates rubrics and non-http video links", () => {
    assert.throws(
      () =>
        buildLearningItemDraft(
          item("p", "Luận", { type: "PEER_REVIEW", rubricJson: '[{"title":"A","max_score":0}]' }),
          banks,
        ),
      /lớn hơn 0/,
    );
    assert.throws(
      () =>
        buildLearningItemDraft(
          item("v", "V", { type: "VIDEO", videoUrl: "javascript:alert(1)" }),
          banks,
        ),
      /http/,
    );
  });

  it("changes only supplied keys on existing items and never the type", () => {
    const existing = {
      title: "Cũ",
      type: "READING" as const,
      estimatedMinutes: 7,
      readingMarkdown: "cũ",
    };
    const updated = buildLearningItemDraft(item("i", "Mới", {}), banks, existing);
    assert.deepEqual(updated, { ...existing, title: "Mới" });
    assert.throws(
      () => buildLearningItemDraft(item("i", "", { type: "VIDEO" }), banks, existing),
      /đổi loại/,
    );
  });
});

describe("buildQuestionDraft", () => {
  const base = { optionA: "a", optionB: "b", correctOptions: "B" };

  it("keeps the correct letter aligned with its option", () => {
    const q = buildQuestionDraft(item("1", "Q?", { ...base, difficulty: "easy" }));
    assert.equal(q.difficulty, "EASY");
    assert.deepEqual(
      q.options.map((o) => o.isCorrect),
      [false, true],
    );
  });

  it("never guesses a missing or unknown correct answer", () => {
    assert.throws(
      () => buildQuestionDraft(item("1", "Q?", { optionA: "a", optionB: "b" })),
      /chưa có đáp án/,
    );
    assert.throws(
      () => buildQuestionDraft(item("1", "Q?", { ...base, correctOptions: "D" })),
      /không khớp/,
    );
    assert.throws(
      () => buildQuestionDraft(item("1", "Q?", { ...base, correctOptions: "A,B" })),
      /một đáp án/,
    );
  });

  it("names the invalid question in a batch and preserves fields on update", () => {
    assert.throws(
      () => buildQuestionDrafts([item("1", "Q?", base), item("2", "Q2?", {})]),
      /Câu 2/,
    );
    const existing = buildQuestionDraft(item("1", "Q?", { ...base, explanation: "vì" }));
    const updated = buildQuestionDraft(item("1", "", { difficulty: "HARD" }), existing);
    assert.deepEqual(updated, { ...existing, difficulty: "HARD" });
  });
});

describe("parseOrderedIds", () => {
  it("requires an exact permutation", () => {
    assert.deepEqual(parseOrderedIds(["b", "a"], ["a", "b"]), ["b", "a"]);
    for (const bad of [["a"], ["a", "a"], ["a", "c"], ["a", "b", "c"]]) {
      assert.throws(() => parseOrderedIds(bad, ["a", "b"]), /đủ và đúng/);
    }
  });
});

describe("assertSameTitle", () => {
  it("ignores whitespace but rejects a different title", () => {
    assertSameTitle(" Bài  1 ", "Bài 1");
    assert.throws(() => assertSameTitle("Bài 1", "Bài 2"), /không khớp/);
  });
});

describe("runBatch", () => {
  const run = async (n: number) => {
    if (n < 0) throw new Error("hỏng");
  };

  it("reports partial success honestly and throws when nothing succeeded", async () => {
    assert.equal(await runBatch([1, 2], String, run, "tạo"), "Đã tạo 2 mục.");
    const partial = await runBatch([1, -2], String, run, "tạo");
    assert.match(partial, /1\/2/);
    assert.match(partial, /"-2": hỏng/);
    await assert.rejects(runBatch([-1], String, run, "tạo"), /Không thành công/);
  });
});
