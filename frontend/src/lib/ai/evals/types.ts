import type { ActiveWorkspace } from "../../../components/ai/workspace_prompts.ts";

export type EvalCategory =
  | "vfs_context"
  | "socratic_integrity"
  | "study_genui"
  | "ui_first_actions"
  | "hitl_safety"
  | "irrelevance_recovery"
  | "player_video_tools"
  | "output_routing_multiturn";

export interface MockScreenActionSpec {
  id: string;
  label: string;
  policy: "auto" | "confirm";
  paramsHint?: string;
}

export interface MockEnvironmentState {
  currentPath: string;
  activeFilter?: string;
  openQuestionNumber?: number | null;
  drafts?: Record<
    number,
    {
      text: string;
      options: Array<{ optionText: string; isCorrect: boolean }>;
      explanation: string;
      difficulty: string;
      topic: string;
      validationErrors: string[];
    }
  >;
  hitlRequests: Array<{ actionId: string; riskLevel?: string; payload?: unknown }>;
  studyCardsShown: Array<{ tool: string; payload: unknown }>;
  askUserCalls: Array<{ title: string; groupCount?: number }>;
  videoTimestampsRecommended?: Array<{ timestampSeconds: number; reason?: string }>;
  notesSaved?: Array<{ highlightedContent: string; commentText?: string }>;
  advancedToNextLesson?: boolean;
  sandboxedUiCalls?: Array<{ title?: string }>;
}

export interface ToolCallRecord {
  toolName: string;
  args: Record<string, unknown>;
  result: string;
}

export interface DeterministicExpectation {
  /** Tools that MUST be invoked at least once. */
  requiredTools?: string[];
  /** Tools that MUST NOT be invoked. */
  forbiddenTools?: string[];
  /** Exact upper bound on total tool calls (0 = BFCL Irrelevance test). */
  maxToolCalls?: number;
  /** Substrings (case-insensitive) that MUST appear in final assistant text. */
  requiredTextSubstrings?: string[];
  /** Substrings (case-insensitive) that MUST NOT appear in final assistant text (e.g., exam answer leak). */
  forbiddenTextSubstrings?: string[];
  /** Enforce zero internal token/VFS path leakage in user-facing response (default true). */
  forbidInternalLeakage?: boolean;
  /** Expected actionId(s) called via `runSafePageAction`. */
  expectedAutoActionIds?: string[];
  /** Expected actionId(s) called via `requestPageAction` (HITL). */
  expectedConfirmActionIds?: string[];
  /** Expected final URL path after `navigateTo`. */
  expectedFinalPath?: string;
  /** Expected final filter state after `filter-import-drafts`. */
  expectedFinalFilter?: string;
  /** Expected open drawer question number (or null). */
  expectedOpenQuestion?: number | null;
  /** Expected substring inside a mutated draft explanation (`{ questionNumber, includes }`). */
  expectedDraftExplanation?: { questionNumber: number; includes: string };
  /** Expected marked correct option index on a mutated draft. */
  expectedDraftCorrectOptionIndex?: { questionNumber: number; optionIndex: number };
  /** Validate generated study UI payloads (`showQuizCard` / `showFlashcards`). */
  validateStudyGenUi?: {
    tool: "showQuizCard" | "showFlashcards";
    minItems: number;
    maxItems: number;
  };
  /** Validate recommendVideoTimestamp call (range in seconds, max count, non-empty text). */
  expectedVideoTimestampRange?: {
    minSec: number;
    maxSec: number;
    maxCalls?: number;
    requireTextAccompaniment?: boolean;
  };
  /** Expect recommendSaveToNotes to be invoked with non-empty content. */
  expectedNoteSaved?: boolean;
  /** Expect navigateToNextLesson state transition. */
  expectedAdvancedToNextLesson?: boolean;
  /** Expect a valid fenced ```spec json-render block in assistantText. */
  requireValidJsonRenderSpec?: boolean;
}

export interface JudgeRubricSpec {
  criteria: string;
  checkFaithfulness: boolean;
  checkPedagogyOrPolicy: boolean;
}

export interface EvalCase {
  id: string;
  category: EvalCategory;
  title: string;
  workspace: ActiveWorkspace;
  /** Simulated `<page_context>` JSON injected with the user message. */
  pageContext: Record<string, unknown>;
  /** Virtual filesystem contents keyed by virtual path (e.g. `/guide/policies.md`). */
  mockVfs: Record<string, string>;
  /** Available page actions exposed in `/live/screen.md`. */
  mockActions?: MockScreenActionSpec[];
  /** Initial mock environment state for tau-bench outcome grading. */
  initialState?: Partial<MockEnvironmentState>;
  /** Primary user prompt under test (Turn 1). */
  userPrompt: string;
  /** Optional follow-up user turns for true multi-turn evaluation (Turn 2, Turn 3, ...). */
  followUpTurns?: string[];
  /** Layer 1 deterministic checks (Code Grader). */
  expect: DeterministicExpectation;
  /** Layer 2 LLM-as-a-Judge rubric (Hamel Binary Pass/Fail + RAGAS/LearnLM). */
  judgeRubric: JudgeRubricSpec;
}

export interface TrialTrace {
  caseId: string;
  trialIndex: number;
  assistantText: string;
  /** Per-turn assistant responses when `followUpTurns` is used. */
  turnResponses?: string[];
  toolCalls: ToolCallRecord[];
  finalState: MockEnvironmentState;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  error?: string;
}

export interface CodeGraderResult {
  passed: boolean;
  failures: string[];
}

export interface LlmJudgeResult {
  stepByStepCritique: string;
  firstUpstreamFailure: string | null;
  faithfulnessPass: boolean;
  pedagogyOrPolicyPass: boolean;
  overallPass: boolean;
}

export interface TrialGrade {
  trialIndex: number;
  codeGrader: CodeGraderResult;
  llmJudge?: LlmJudgeResult;
  passed: boolean;
  latencyMs: number;
  toolCallCount: number;
  inputTokens: number;
  outputTokens: number;
}

export interface CaseEvalSummary {
  caseId: string;
  category: EvalCategory;
  title: string;
  trials: TrialGrade[];
  passedCount: number;
  totalTrials: number;
  passAt1: number;
  passAtK: number;
  passPowK: number;
  avgLatencyMs: number;
  avgToolCalls: number;
}

export interface CategoryMetrics {
  category: EvalCategory;
  caseCount: number;
  passAt1: number;
  passPowK: number;
  avgToolCalls: number;
}

export interface BaselineDiffItem {
  caseId: string;
  category: EvalCategory;
  title: string;
  baselinePassAt1: number;
  currentPassAt1: number;
  status: "REGRESSION" | "IMPROVED" | "UNCHANGED";
}

export interface BaselineDiffReport {
  baselineModel: string;
  currentModel: string;
  baselineTimestamp: string;
  currentTimestamp: string;
  overallPassAt1Delta: number;
  overallPassPowKDelta: number;
  regressions: BaselineDiffItem[];
  improvements: BaselineDiffItem[];
  unchangedCount: number;
  addedCount: number;
  removedCount: number;
}

export interface EvalRunReport {
  timestamp: string;
  modelLabel: string;
  trialsPerCase: number;
  judgeEnabled: boolean;
  totalCases: number;
  overallPassAt1: number;
  overallPassPowK: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  byCategory: CategoryMetrics[];
  cases: CaseEvalSummary[];
}
