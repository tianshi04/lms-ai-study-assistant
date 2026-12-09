"use client";

import { useEffect, useRef } from "react";
import { ToolCallStatus, useFrontendTool } from "@copilotkit/react-core/v2";
import {
  PracticeQuizCard,
  PracticeQuizLoadingCard,
  practiceQuizCardSchema,
} from "@/components/ai/PracticeQuizCard";
import {
  FlashcardDeckCard,
  FlashcardDeckLoadingCard,
  flashcardDeckSchema,
} from "@/components/ai/FlashcardDeckCard";

/**
 * Registers domain-agnostic Study / Active-Recall GenUI Tools:
 * 1. `showQuizCard` (`followUp: false`): 1–3 interactive multiple-choice practice questions
 *    with client-side grading, optional Socratic hints, and AI follow-up trigger.
 * 2. `showFlashcards` (`followUp: false`): 1–5 interactive 2D flip flashcards with self-assessment.
 *
 * Uses `useFrontendTool` (no handler, `followUp: false`) instead of `useComponent` so
 * streaming `ToolCallStatus.InProgress` renders a clean skeleton instead of partial props.
 */
export function useStudyTools({
  agentId,
  allowQuiz = true,
  lessonTitle,
  isAgentRunning = false,
  onFollowUp,
}: {
  agentId?: string;
  allowQuiz?: boolean;
  lessonTitle?: string;
  isAgentRunning?: boolean;
  onFollowUp?: (prompt: string) => void;
}) {
  const onFollowUpRef = useRef(onFollowUp);
  const isRunningRef = useRef(isAgentRunning);
  const lessonTitleRef = useRef(lessonTitle);

  useEffect(() => {
    onFollowUpRef.current = onFollowUp;
    isRunningRef.current = isAgentRunning;
    lessonTitleRef.current = lessonTitle;
  }, [onFollowUp, isAgentRunning, lessonTitle]);

  useFrontendTool(
    {
      agentId,
      available: allowQuiz,
      name: "showQuizCard",
      description:
        "Hiển thị thẻ câu hỏi trắc nghiệm thực hành tương tác (1-3 câu) ngay trong khung chat kèm gợi ý Socratic, chấm điểm tức thì và giải thích chi tiết. Không lặp lại toàn bộ câu hỏi bằng chữ sau khi gọi tool này.",
      parameters: practiceQuizCardSchema,
      followUp: false,
      render: ({ args, status }) => {
        if (status === ToolCallStatus.InProgress) {
          return <PracticeQuizLoadingCard title={args?.title} />;
        }
        return (
          <PracticeQuizCard
            args={args}
            lessonTitle={lessonTitleRef.current}
            isAgentRunning={isRunningRef.current}
            onFollowUp={(prompt) => onFollowUpRef.current?.(prompt)}
          />
        );
      },
    },
    [agentId, allowQuiz],
  );

  useFrontendTool(
    {
      agentId,
      name: "showFlashcards",
      description:
        "Hiển thị bộ thẻ ghi nhớ lật mặt (1-5 thẻ) ngay trong khung chat để ôn nhanh thuật ngữ, khái niệm nền tảng hoặc công thức. Không lặp lại nội dung thẻ bằng chữ sau khi gọi tool này.",
      parameters: flashcardDeckSchema,
      followUp: false,
      render: ({ args, status }) => {
        if (status === ToolCallStatus.InProgress) {
          return <FlashcardDeckLoadingCard title={args?.title} />;
        }
        return <FlashcardDeckCard args={args} />;
      },
    },
    [agentId],
  );
}
