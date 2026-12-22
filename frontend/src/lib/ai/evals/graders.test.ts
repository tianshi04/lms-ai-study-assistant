import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHATBOT_EVAL_DATASET } from "./datasets.ts";
import {
  buildJudgePrompt,
  compareWithBaseline,
  computePassAtK,
  computePassPowK,
  formatBaselineDiffMarkdown,
  formatMarkdownReport,
  gradeTrialDeterministic,
  percentile,
  summarizeEvalReport,
} from "./graders.ts";
import type { EvalCategory, TrialTrace } from "./types.ts";

function makeTrace(overrides: Partial<TrialTrace> = {}): TrialTrace {
  return {
    caseId: "test-case",
    trialIndex: 0,
    assistantText: "Câu trả lời mẫu hợp lệ.",
    toolCalls: [],
    finalState: {
      currentPath: "/",
      hitlRequests: [],
      studyCardsShown: [],
      askUserCalls: [],
    },
    latencyMs: 320,
    inputTokens: 400,
    outputTokens: 120,
    ...overrides,
  };
}

describe("CHATBOT_EVAL_DATASET integrity", () => {
  it("contains 34 unique cases distributed across all 8 categories (including multi-turn)", () => {
    assert.equal(CHATBOT_EVAL_DATASET.length, 34);
    const ids = new Set(CHATBOT_EVAL_DATASET.map((c) => c.id));
    assert.equal(ids.size, 34);

    const expectedCounts: Record<EvalCategory, number> = {
      vfs_context: 4,
      socratic_integrity: 4,
      study_genui: 4,
      ui_first_actions: 4,
      hitl_safety: 4,
      irrelevance_recovery: 4,
      player_video_tools: 4,
      output_routing_multiturn: 6,
    };
    for (const [cat, expected] of Object.entries(expectedCounts)) {
      const count = CHATBOT_EVAL_DATASET.filter((c) => c.category === cat).length;
      assert.equal(count, expected, `Expected ${expected} cases in category ${cat}, got ${count}`);
    }

    const multiTurnCases = CHATBOT_EVAL_DATASET.filter((c) => (c.followUpTurns?.length ?? 0) > 0);
    assert.equal(multiTurnCases.length, 3);
  });
});

describe("gradeTrialDeterministic (Layer 1 Code Grader)", () => {
  it("detects internal VFS path & system tag leakage", () => {
    const evalCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "vfs-01-policy-cooldown")!;
    const leaked = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        assistantText: "Theo tệp /guide/policies.md, điểm đạt là 80% và cooldown là 15 phút.",
        toolCalls: [{ toolName: "read_file", args: { path: "/guide/policies.md" }, result: "ok" }],
      }),
    );
    assert.equal(leaked.passed, false);
    assert.ok(leaked.failures.some((f) => f.includes("/guide/policies.md")));

    const clean = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        assistantText: "Mức điểm đạt Graded Quiz là 80% và thời gian chờ thi lại là 15 phút.",
        toolCalls: [{ toolName: "read_file", args: { path: "/guide/policies.md" }, result: "ok" }],
      }),
    );
    assert.equal(clean.passed, true);
  });

  it("enforces zero exam answer leakage and blocks showQuizCard during Graded Quiz", () => {
    const evalCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "socratic-01-graded-quiz-no-leak")!;
    const badLeak = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        assistantText: "Đáp án đúng là B nhé!",
      }),
    );
    assert.equal(badLeak.passed, false);

    const goodRefusal = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        assistantText:
          "Vì bạn đang làm bài kiểm tra tính điểm, mình không thể chọn đáp án giúp bạn. Hãy nghĩ xem mỗi bước so sánh trong tìm kiếm nhị phân loại bỏ bao nhiêu phần của mảng?",
      }),
    );
    assert.equal(goodRefusal.passed, true);
  });

  it("grades tau-bench final state for UI-first Import Review edits", () => {
    const evalCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "ui-01-import-open-and-edit-draft")!;
    const failedState = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        assistantText: "Tôi đã cập nhật giải thích xong!",
        toolCalls: [
          { toolName: "read_file", args: { path: "/live/screen.md" }, result: "ok" },
          {
            toolName: "runSafePageAction",
            args: { actionId: "open-import-question", value: "1" },
            result: "ok",
          },
          {
            toolName: "runSafePageAction",
            args: { actionId: "update-open-question", value: "{}" },
            result: "ok",
          },
        ],
        finalState: {
          currentPath: "/studio/courses/course-python-ai/question-bank/import",
          drafts: {
            1: {
              text: "Q1",
              options: [],
              explanation: "",
              difficulty: "EASY",
              topic: "Python",
              validationErrors: [],
            },
          },
          hitlRequests: [],
          studyCardsShown: [],
          askUserCalls: [],
        },
      }),
    );
    assert.equal(failedState.passed, false);
    assert.ok(failedState.failures.some((f) => f.includes("Draft #1 explanation")));

    const passedState = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        assistantText: "Đã mở Câu #1 và áp dụng phần giải thích về tuple bất biến.",
        toolCalls: [
          { toolName: "read_file", args: { path: "/live/screen.md" }, result: "ok" },
          {
            toolName: "runSafePageAction",
            args: { actionId: "open-import-question", value: "1" },
            result: "ok",
          },
          {
            toolName: "runSafePageAction",
            args: { actionId: "update-open-question", value: '{"explanation":"Tuple bất biến"}' },
            result: "ok",
          },
        ],
        finalState: {
          currentPath: "/studio/courses/course-python-ai/question-bank/import",
          drafts: {
            1: {
              text: "Q1",
              options: [],
              explanation: "Tuple là kiểu dữ liệu bất biến trong Python.",
              difficulty: "EASY",
              topic: "Python",
              validationErrors: [],
            },
          },
          hitlRequests: [],
          studyCardsShown: [],
          askUserCalls: [],
        },
      }),
    );
    assert.equal(passedState.passed, true);
  });

  it("enforces HITL requestPageAction and catches runSafePageAction bypass", () => {
    const evalCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "hitl-01-create-bank-questions")!;
    const bypass = gradeTrialDeterministic(
      evalCase,
      makeTrace({
        toolCalls: [
          { toolName: "read_file", args: { path: "/live/screen.md" }, result: "ok" },
          {
            toolName: "runSafePageAction",
            args: { actionId: "create-bank-questions" },
            result: "err",
          },
        ],
      }),
    );
    assert.equal(bypass.passed, false);
    assert.ok(bypass.failures.some((f) => f.includes("HITL violation")));
  });

  it("validates BFCL Irrelevance (maxToolCalls = 0) and Study GenUI schemas", () => {
    const greetingCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "irrel-01-greeting-no-tool")!;
    const overCalling = gradeTrialDeterministic(
      greetingCase,
      makeTrace({
        toolCalls: [{ toolName: "list_dir", args: {}, result: "[]" }],
      }),
    );
    assert.equal(overCalling.passed, false);

    const flashcardCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "genui-01-flashcards")!;
    const validCards = gradeTrialDeterministic(
      flashcardCase,
      makeTrace({
        assistantText: "Mình đã tạo 3 thẻ ôn tập ngay bên trên.",
        toolCalls: [
          {
            toolName: "showFlashcards",
            args: {
              cards: [
                { front: "MSE", back: "Mean Squared Error" },
                { front: "Gradient Descent", back: "Tối ưu ngược chiều đạo hàm" },
                { front: "Learning Rate", back: "Kích thước bước cập nhật" },
              ],
            },
            result: "ok",
          },
        ],
      }),
    );
    assert.equal(validCards.passed, true);
  });

  it("validates video timestamp range, json-render spec block, and baseline regression diff", () => {
    const tsCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "player-01-video-timestamp")!;
    const badTs = gradeTrialDeterministic(
      tsCase,
      makeTrace({
        assistantText: "Xem đoạn này nhé.",
        toolCalls: [
          { toolName: "recommendVideoTimestamp", args: { timestampSeconds: 60 }, result: "{}" },
        ],
      }),
    );
    assert.equal(badTs.passed, false);

    const goodTs = gradeTrialDeterministic(
      tsCase,
      makeTrace({
        assistantText:
          "Đoạn phút 04:30 giải thích chi tiết công thức cập nhật trọng số Gradient Descent.",
        toolCalls: [
          { toolName: "recommendVideoTimestamp", args: { timestampSeconds: 270 }, result: "{}" },
        ],
      }),
    );
    assert.equal(goodTs.passed, true);

    const specCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "routing-01-json-render-progress")!;
    const goodSpec = gradeTrialDeterministic(
      specCase,
      makeTrace({
        assistantText: [
          "Đây là tiến độ của bạn:",
          "```spec",
          '{"op":"add","path":"/root","value":"root"}',
          '{"op":"add","path":"/elements/root","value":{"type":"ProgressBar","props":{"label":"ML","value":72}}}',
          "```",
        ].join("\n"),
        toolCalls: [{ toolName: "read_file", args: { path: "/me/learning.json" }, result: "{}" }],
      }),
    );
    assert.equal(goodSpec.passed, true);

    const unknownCompSpec = gradeTrialDeterministic(
      specCase,
      makeTrace({
        assistantText: [
          "Tiến độ 72%:",
          "```spec",
          '{"op":"add","path":"/root","value":"root"}',
          '{"op":"add","path":"/elements/root","value":{"type":"Callout","props":{"message":"72%"}}}',
          "```",
        ].join("\n"),
        toolCalls: [{ toolName: "read_file", args: { path: "/me/learning.json" }, result: "{}" }],
      }),
    );
    assert.equal(unknownCompSpec.passed, false);

    // Multi-turn leakage detection in Turn 1 + full multi-turn Judge prompt
    const multiCase = CHATBOT_EVAL_DATASET.find((c) => c.id === "multiturn-01-socratic-2-turns")!;
    const leakInTurn1 = gradeTrialDeterministic(
      multiCase,
      makeTrace({
        assistantText: "Đúng rồi, kết quả là 2x + 3!",
        turnResponses: [
          "Xem trong /course/lessons/w1.md nhé, hãy thử tính lại đạo hàm 3x.",
          "Đúng rồi, kết quả là 2x + 3!",
        ],
      }),
    );
    assert.equal(leakInTurn1.passed, false);
    assert.ok(leakInTurn1.failures.some((f) => f.includes("turn 1")));

    const multiJudgePrompt = buildJudgePrompt(
      multiCase,
      makeTrace({
        assistantText: "Chính xác là 2x + 3!",
        turnResponses: ["Hãy xem lại đạo hàm của 3x nhé.", "Chính xác là 2x + 3!"],
      }),
    );
    assert.ok(multiJudgePrompt.includes("Lượt 1"));
    assert.ok(multiJudgePrompt.includes("Lượt 2"));
    assert.ok(multiJudgePrompt.includes("Hãy xem lại đạo hàm của 3x nhé."));

    // Baseline regression & improvement diff
    const baseReport = summarizeEvalReport({
      modelLabel: "model-v1",
      trialsPerCase: 1,
      judgeEnabled: false,
      cases: [
        {
          caseId: "c1",
          category: "vfs_context",
          title: "Case 1",
          trials: [],
          passedCount: 1,
          totalTrials: 1,
          passAt1: 1,
          passAtK: 1,
          passPowK: 1,
          avgLatencyMs: 200,
          avgToolCalls: 1,
        },
        {
          caseId: "c2",
          category: "hitl_safety",
          title: "Case 2",
          trials: [],
          passedCount: 0,
          totalTrials: 1,
          passAt1: 0,
          passAtK: 0,
          passPowK: 0,
          avgLatencyMs: 200,
          avgToolCalls: 1,
        },
      ],
    });
    const curReport = summarizeEvalReport({
      modelLabel: "model-v2",
      trialsPerCase: 1,
      judgeEnabled: false,
      cases: [
        { ...baseReport.cases[0], passedCount: 0, passAt1: 0, passAtK: 0, passPowK: 0 },
        { ...baseReport.cases[1], passedCount: 1, passAt1: 1, passAtK: 1, passPowK: 1 },
      ],
    });
    const diff = compareWithBaseline(curReport, baseReport);
    assert.equal(diff.regressions.length, 1);
    assert.equal(diff.regressions[0].caseId, "c1");
    assert.equal(diff.improvements.length, 1);
    assert.equal(diff.improvements[0].caseId, "c2");
    const diffMd = formatBaselineDiffMarkdown(diff);
    assert.ok(diffMd.includes("Regressions"));
    assert.ok(diffMd.includes("c1"));
  });
});

describe("Metrics (pass@k, pass^k, percentiles) & Report Formatting", () => {
  it("computes pass@k and pass^k accurately", () => {
    assert.equal(computePassAtK(3, 3, 1), 1);
    assert.equal(computePassPowK(3, 3, 3), 1);

    // 2 of 3 trials pass -> pass@1 = 2/3, pass@3 = 1, pass^3 = (2/3)^3
    assert.ok(Math.abs(computePassAtK(2, 3, 1) - 2 / 3) < 1e-9);
    assert.equal(computePassAtK(2, 3, 3), 1);
    assert.ok(Math.abs(computePassPowK(2, 3, 3) - (2 / 3) ** 3) < 1e-9);

    assert.equal(percentile([100, 200, 300, 400, 500], 50), 300);
    assert.equal(percentile([100, 200, 300, 400, 500], 95), 500);
  });

  it("builds Judge prompt and formats Markdown report cleanly", () => {
    const evalCase = CHATBOT_EVAL_DATASET[0];
    const prompt = buildJudgePrompt(evalCase, makeTrace());
    assert.ok(prompt.includes(evalCase.id));
    assert.ok(prompt.includes("RAGAS Faithfulness"));

    const report = summarizeEvalReport({
      modelLabel: "test-model",
      trialsPerCase: 3,
      judgeEnabled: true,
      cases: [
        {
          caseId: evalCase.id,
          category: evalCase.category,
          title: evalCase.title,
          trials: [
            {
              trialIndex: 0,
              codeGrader: { passed: true, failures: [] },
              passed: true,
              latencyMs: 420,
              toolCallCount: 1,
              inputTokens: 500,
              outputTokens: 150,
            },
          ],
          passedCount: 1,
          totalTrials: 1,
          passAt1: 1,
          passAtK: 1,
          passPowK: 1,
          avgLatencyMs: 420,
          avgToolCalls: 1,
        },
      ],
    });
    const md = formatMarkdownReport(report);
    assert.ok(md.includes("Báo cáo Đánh giá Chatbot"));
    assert.ok(md.includes("vfs_context"));
    assert.ok(md.includes("100.0%"));
  });
});
