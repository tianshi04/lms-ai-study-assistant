"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface FollowUpSuggestionItem {
  title: string;
  message: string;
}

export interface GenerateSuggestionsInput {
  threadId?: string;
  lastUserMessage: string;
  lastAssistantMessage: string;
}

/**
 * O(1) low-latency follow-up suggestion hook calling `POST /api/ai/suggestions`
 * with only the latest user + assistant turn (no full history, no tool schemas, no RAG context).
 * When `threadId` is supplied, the server also persists `last_suggestions` via Next.js `after()`.
 */
export function useDynamicFollowUpSuggestions() {
  const [followUpSuggestions, setFollowUpSuggestions] = useState<FollowUpSuggestionItem[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const clearFollowUpSuggestions = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setFollowUpSuggestions([]);
  }, []);

  const generateFollowUpSuggestions = useCallback(async (input: GenerateSuggestionsInput) => {
    const userSnippet = input.lastUserMessage.trim().slice(0, 450);
    const assistantSnippet = input.lastAssistantMessage.trim().slice(0, 900);
    if (!userSnippet && !assistantSnippet) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/ai/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: input.threadId ?? "",
          lastUserMessage: userSnippet,
          lastAssistantMessage: assistantSnippet,
        }),
        signal: controller.signal,
      });
      if (!res.ok || controller.signal.aborted) return;

      const data = (await res.json()) as { suggestions?: FollowUpSuggestionItem[] };
      if (controller.signal.aborted) return;

      const valid = (data.suggestions ?? [])
        .filter((item) => item.title?.trim() && item.message?.trim())
        .slice(0, 3)
        .map((item) => ({
          title: item.title.trim(),
          message: item.message.trim(),
        }));
      setFollowUpSuggestions(valid);
    } catch {
      // Ignore abort or transient suggestion fetch errors
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  return {
    followUpSuggestions,
    generateFollowUpSuggestions,
    clearFollowUpSuggestions,
  };
}
