"use client";

import { useId, useState } from "react";
import { useAgent } from "@copilotkit/react-core/v2";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Lightbulb,
  MessageSquarePlus,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { Skeleton } from "@/components/ui/Skeleton";
import { AIChatMarkdownRenderer } from "@/components/ai/AIChatMarkdownRenderer";

export const practiceQuizQuestionSchema = z.object({
  question: z.string().describe("Nội dung câu hỏi thực hành ngắn gọn, rõ ràng"),
  options: z.array(z.string()).min(2).max(5).describe("Danh sách 2 đến 5 phương án trả lời"),
  correctIndex: z
    .number()
    .int()
    .min(0)
    .describe("Chỉ số (bắt đầu từ 0) của phương án đúng trong mảng options"),
  explanation: z
    .string()
    .describe("Giải thích ngắn gọn bản chất vì sao đáp án đó đúng (và lưu ý lỗi thường gặp)"),
  hint: z
    .string()
    .optional()
    .describe("Gợi ý tư duy Socratic nhẹ trước khi học viên chọn đáp án (không lộ đáp án)"),
});

export const practiceQuizCardSchema = z.object({
  title: z
    .string()
    .optional()
    .describe("Tiêu đề ngắn cho bộ câu hỏi luyện tập (ví dụ: 'Kiểm tra nhanh khái niệm')"),
  questions: z
    .array(practiceQuizQuestionSchema)
    .min(1)
    .max(3)
    .describe("Danh sách 1 đến 3 câu hỏi luyện tập tương tác"),
});

export type PracticeQuizCardArgs = z.infer<typeof practiceQuizCardSchema>;

const OPTION_LETTERS = ["A", "B", "C", "D", "E"] as const;

export function PracticeQuizLoadingCard({ title }: { title?: string }) {
  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 border border-outline-variant/35 space-y-2.5 w-full"
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
        <HelpCircle className="size-3.5 text-primary animate-pulse shrink-0" aria-hidden="true" />
        <span className="truncate">
          {title ? `Đang tạo câu hỏi: ${title}…` : "Đang tạo câu hỏi thực hành…"}
        </span>
      </div>
      <Skeleton className="h-4 w-5/6" />
      <div className="space-y-1.5">
        <Skeleton className="h-9 w-full rounded-xl" />
        <Skeleton className="h-9 w-full rounded-xl" />
        <Skeleton className="h-9 w-full rounded-xl" />
      </div>
    </Surface>
  );
}

export function PracticeQuizCard({
  args,
  agentId = "default",
  lessonTitle,
  onFollowUp,
}: {
  args?: Partial<PracticeQuizCardArgs>;
  agentId?: string;
  lessonTitle?: string;
  onFollowUp?: (prompt: string) => void;
}) {
  const { agent } = useAgent({ agentId });
  const isAgentRunning = Boolean(agent?.isRunning);
  const questionHeadingId = useId();
  const validQuestions = (args?.questions ?? []).filter(
    (q) =>
      q &&
      typeof q.question === "string" &&
      q.question.trim().length > 0 &&
      Array.isArray(q.options) &&
      q.options.length >= 2 &&
      typeof q.correctIndex === "number" &&
      q.correctIndex >= 0 &&
      q.correctIndex < q.options.length,
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedByQuestion, setSelectedByQuestion] = useState<Record<number, number>>({});
  const [revealedHints, setRevealedHints] = useState<Record<number, boolean>>({});

  if (validQuestions.length === 0) return null;

  const safeIndex = Math.min(currentIndex, validQuestions.length - 1);
  const currentQ = validQuestions[safeIndex];
  const selectedIndex = selectedByQuestion[safeIndex];
  const isAnswered = selectedIndex !== undefined;
  const isCorrect = isAnswered && selectedIndex === currentQ.correctIndex;
  const isHintOpen = Boolean(revealedHints[safeIndex]);

  const answeredCount = Object.keys(selectedByQuestion).length;
  const correctCount = validQuestions.reduce(
    (acc, q, idx) => (selectedByQuestion[idx] === q.correctIndex ? acc + 1 : acc),
    0,
  );
  const progressPercent = Math.round((answeredCount / validQuestions.length) * 100);
  const isAllAnswered = answeredCount === validQuestions.length;

  const handleSelectOption = (optionIndex: number) => {
    if (isAnswered) return;
    setSelectedByQuestion((prev) => ({ ...prev, [safeIndex]: optionIndex }));
  };

  const handleReset = () => {
    setSelectedByQuestion({});
    setRevealedHints({});
    setCurrentIndex(0);
  };

  const handleAskFollowUp = () => {
    if (!onFollowUp || isAgentRunning || !isAnswered) return;
    const chosenText = currentQ.options[selectedIndex] ?? "";
    const correctText = currentQ.options[currentQ.correctIndex] ?? "";
    const lessonPrefix = lessonTitle ? `Về câu hỏi ôn tập ở bài "${lessonTitle}": ` : "";
    const prompt = isCorrect
      ? `${lessonPrefix}Ở câu hỏi "${currentQ.question}", tôi đã chọn đúng "${correctText}". Hãy cho tôi một ví dụ thực tế mở rộng để hiểu sâu hơn.`
      : `${lessonPrefix}Ở câu hỏi "${currentQ.question}", tôi đã chọn "${chosenText}" nhưng đáp án đúng là "${correctText}". Hãy giải thích bản chất chỗ nhầm lẫn này theo hướng gợi mở.`;
    onFollowUp(prompt);
  };

  return (
    <Surface
      variant="low"
      shape="2xl"
      className="my-1.5 p-3 border border-outline-variant/40 space-y-3 w-full shadow-2xs"
    >
      {/* Header & Progress */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <HelpCircle className="size-3.5 text-primary shrink-0" aria-hidden="true" />
            <span className="text-xs font-bold text-on-surface truncate">
              {args?.title || "Câu hỏi luyện tập nhanh"}
            </span>
          </div>
          <Badge size="sm" variant="secondary" className="text-xs shrink-0">
            Câu {safeIndex + 1} / {validQuestions.length}
          </Badge>
        </div>
        {validQuestions.length > 1 && (
          <Progress.Linear
            value={progressPercent}
            aria-label={`Tiến độ hoàn thành ${answeredCount} trên ${validQuestions.length} câu`}
          />
        )}
      </div>

      {/* Question Text */}
      <div id={questionHeadingId} className="font-semibold">
        <AIChatMarkdownRenderer content={currentQ.question} controls={false} compact />
      </div>

      {/* Optional Socratic Hint (only before answering) */}
      {currentQ.hint && !isAnswered && (
        <div>
          {!isHintOpen ? (
            <Button
              type="button"
              variant="text"
              size="xs"
              onClick={() => setRevealedHints((prev) => ({ ...prev, [safeIndex]: true }))}
              leadingIcon={<Lightbulb className="size-3.5" aria-hidden="true" />}
              className="h-7 px-2 text-xs text-warning-text hover:bg-warning/10"
            >
              Xem gợi ý
            </Button>
          ) : (
            <div className="rounded-xl bg-warning/10 border border-warning/30 p-2.5 text-xs text-warning-text leading-relaxed flex items-start gap-2">
              <Lightbulb className="size-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <AIChatMarkdownRenderer
                content={currentQ.hint}
                controls={false}
                compact
                className="flex-1 min-w-0 text-xs text-warning-text"
              />
            </div>
          )}
        </div>
      )}

      {/* Full-width Multi-line Options (WCAG radiogroup) */}
      <div role="radiogroup" aria-labelledby={questionHeadingId} className="flex flex-col gap-1.5">
        {currentQ.options.map((opt, optIdx) => {
          const isThisSelected = selectedIndex === optIdx;
          const isThisCorrect = optIdx === currentQ.correctIndex;

          let stateStyle =
            "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container hover:border-primary/40";
          if (isAnswered) {
            if (isThisCorrect) {
              stateStyle = "bg-success/10 border-success/40 text-on-surface";
            } else if (isThisSelected && !isThisCorrect) {
              stateStyle = "bg-destructive/10 border-destructive/40 text-on-surface";
            } else {
              stateStyle =
                "bg-surface-container-lowest/60 border-outline-variant/25 text-on-surface-variant opacity-75";
            }
          }

          return (
            <button
              key={`${safeIndex}-${optIdx}`}
              type="button"
              role="radio"
              aria-checked={isThisSelected}
              disabled={isAnswered}
              onClick={() => handleSelectOption(optIdx)}
              className={`w-full min-h-10 py-2 px-2.5 rounded-xl border text-left text-xs leading-snug transition-colors flex items-start gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                isAnswered ? "cursor-default" : "cursor-pointer"
              } ${stateStyle}`}
            >
              <span className="size-5 rounded-md bg-surface-container text-on-surface-variant text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {OPTION_LETTERS[optIdx] ?? optIdx + 1}
              </span>
              <span className="flex-1 min-w-0">
                <AIChatMarkdownRenderer
                  content={opt}
                  controls={false}
                  compact
                  as="span"
                  className="text-xs leading-snug"
                />
              </span>
              {isAnswered && isThisCorrect && (
                <CheckCircle2 className="size-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
              )}
              {isAnswered && isThisSelected && !isThisCorrect && (
                <XCircle className="size-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      {/* Live Feedback & Explanation */}
      {isAnswered && (
        <output
          aria-live="polite"
          className={`block rounded-xl p-2.5 border text-xs leading-relaxed space-y-1.5 ${
            isCorrect
              ? "bg-success/10 border-success/35"
              : "bg-destructive/10 border-destructive/35"
          }`}
        >
          <div
            className={`font-bold flex items-center gap-1.5 ${
              isCorrect ? "text-success" : "text-destructive"
            }`}
          >
            {isCorrect ? (
              <>
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Chính xác!</span>
              </>
            ) : (
              <>
                <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Chưa đúng — Đáp án đúng là{" "}
                  {OPTION_LETTERS[currentQ.correctIndex] ?? currentQ.correctIndex + 1}
                </span>
              </>
            )}
          </div>
          <AIChatMarkdownRenderer
            content={currentQ.explanation}
            controls={false}
            compact
            className="text-xs"
          />
          {onFollowUp && (
            <div className="pt-1">
              <Button
                type="button"
                variant="tonal"
                size="xs"
                disabled={isAgentRunning}
                onClick={handleAskFollowUp}
                leadingIcon={<MessageSquarePlus className="size-3.5" aria-hidden="true" />}
                className="h-7 px-2.5 text-xs"
              >
                {isCorrect ? "Tìm hiểu sâu hơn" : "Hỏi AI giải thích thêm"}
              </Button>
            </div>
          )}
        </output>
      )}

      {/* Footer Stepper & Summary */}
      {(validQuestions.length > 1 || isAllAnswered) && (
        <div className="pt-2 border-t border-outline-variant/25 flex items-center justify-between gap-2 flex-wrap">
          {isAllAnswered ? (
            <div className="flex items-center gap-2">
              <Badge
                size="sm"
                variant={correctCount === validQuestions.length ? "success" : "secondary"}
                className="text-xs"
              >
                Đúng {correctCount}/{validQuestions.length}
              </Badge>
              <Button
                type="button"
                variant="text"
                size="xs"
                onClick={handleReset}
                leadingIcon={<RotateCcw className="size-3" aria-hidden="true" />}
                className="h-7 px-2 text-xs"
              >
                Làm lại
              </Button>
            </div>
          ) : (
            <span className="text-xs text-on-surface-variant">
              Đã trả lời {answeredCount}/{validQuestions.length}
            </span>
          )}

          {validQuestions.length > 1 && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outlined"
                size="xs"
                disabled={safeIndex === 0}
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                leadingIcon={<ChevronLeft className="size-3.5" aria-hidden="true" />}
                className="h-7 px-2 text-xs"
              >
                Trước
              </Button>
              <Button
                type="button"
                variant="outlined"
                size="xs"
                disabled={safeIndex === validQuestions.length - 1}
                onClick={() =>
                  setCurrentIndex((prev) => Math.min(validQuestions.length - 1, prev + 1))
                }
                trailingIcon={<ChevronRight className="size-3.5" aria-hidden="true" />}
                className="h-7 px-2 text-xs"
              >
                Sau
              </Button>
            </div>
          )}
        </div>
      )}
    </Surface>
  );
}
