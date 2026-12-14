"use client";

import { useMemo } from "react";
import { useConfigureSuggestions, useSuggestions } from "@copilotkit/react-core/v2";

export interface FollowUpSuggestionItem {
  title: string;
  message: string;
  isLoading?: boolean;
}

const FOLLOW_UP_INSTRUCTIONS =
  "Đề xuất 2 đến 3 câu hỏi hoặc bước tiếp theo tự nhiên, sát với nội dung cuộc trò chuyện vừa rồi bằng tiếng Việt. Mỗi `title` phải thật ngắn gọn (3–6 từ tiếng Việt để hiển thị trên 1 dòng chip), còn `message` là câu hỏi đầy đủ gửi cho trợ lý khi người dùng bấm chọn.";

/**
 * Configures CopilotKit v2's native `SuggestionEngine` (`useConfigureSuggestions` + `useSuggestions`)
 * to generate 2–3 contextual Vietnamese follow-up chips after each assistant turn without touching
 * the chat message stream (works reliably across Gemini, Claude, and OpenAI models).
 */
export function useDynamicFollowUpSuggestions(agentId: string) {
  useConfigureSuggestions(
    {
      instructions: FOLLOW_UP_INSTRUCTIONS,
      minSuggestions: 2,
      maxSuggestions: 3,
      available: "after-first-message",
      providerAgentId: "suggestionAgent",
      consumerAgentId: agentId,
    },
    [agentId],
  );

  const { suggestions, clearSuggestions } = useSuggestions({ agentId });

  const followUpSuggestions = useMemo<FollowUpSuggestionItem[]>(
    () =>
      suggestions
        .filter(
          (item) =>
            !item.isLoading &&
            typeof item.title === "string" &&
            item.title.trim().length > 0 &&
            typeof item.message === "string" &&
            item.message.trim().length > 0,
        )
        .slice(0, 3)
        .map((item) => ({
          title: item.title.trim(),
          message: item.message.trim(),
        })),
    [suggestions],
  );

  return {
    followUpSuggestions,
    clearFollowUpSuggestions: clearSuggestions,
  };
}
