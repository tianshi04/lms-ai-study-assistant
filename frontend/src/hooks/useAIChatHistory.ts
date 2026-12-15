"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { getMessageText } from "@/components/ai/utils";
import type { FollowUpSuggestionItem } from "@/components/ai/tools/useFollowUpSuggestionsTool";
import type { ChatAttachment } from "@/lib/ai_attachments";
import { fetchChatThreadMessages, useSaveChatTurnMutation } from "@/lib/queries/useAiChatQueries";
import { ChatMessageRole, type ChatThreadItem } from "@/gen/ai_chat/v1/ai_chat_pb";

export interface CompletedTurnInfo {
  threadId: string;
  userMessage: string;
  assistantMessage: string;
}

interface PendingTurn {
  userMessage: string;
  userAttachments: Array<{ filename: string; mediaType: string; kind: string }>;
}

interface AgentMessageLike {
  id?: string;
  role: string;
  content?: unknown;
  toolCalls?: Array<{ function?: { name?: string }; name?: string }>;
}

interface AgentLike {
  isRunning?: boolean;
  messages?: AgentMessageLike[];
  abortRun?: () => void;
  setMessages?: (msgs: unknown[]) => void;
  reset?: () => void;
}

const TOOL_SUMMARY_LABELS: Record<string, string> = {
  showQuizCard: "Đã tạo bộ câu hỏi thực hành tương tác.",
  showFlashcards: "Đã tạo bộ thẻ ghi nhớ ôn tập.",
  showNavigationCards: "Đã hiển thị thẻ điều hướng nhanh.",
  generateSandboxedUi: "Đã tạo trực quan hóa tương tác.",
  findCourses: "Đã hiển thị danh sách khóa học phù hợp.",
  getMyLearningOverview: "Đã hiển thị tổng quan tiến độ học tập.",
  recommendVideoTimestamp: "Đã gợi ý mốc thời gian quan trọng trong video.",
  recommendSaveToNotes: "Đã đề xuất lưu ghi chú bài học.",
};

function summarizeToolOnlyTurn(tailMessages: AgentMessageLike[]): string {
  const summaries: string[] = [];
  let hasActivity = false;
  let hasAnyTool = false;

  for (const msg of tailMessages) {
    if (msg.role === "activity") {
      hasActivity = true;
    }
    if (msg.role === "assistant" && Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
      hasAnyTool = true;
      for (const tc of msg.toolCalls) {
        const name = tc.function?.name || tc.name || "";
        const label = TOOL_SUMMARY_LABELS[name];
        if (label && !summaries.includes(label)) {
          summaries.push(label);
        }
      }
    }
  }

  if (summaries.length > 0) return summaries.join(" ");
  if (hasActivity) return TOOL_SUMMARY_LABELS.generateSandboxedUi;
  if (hasAnyTool) return "Đã thực hiện thao tác tương tác.";
  return "";
}

/**
 * Shared client controller for persisting & hydrating AI chat threads via PostgreSQL (AiChatService).
 * Uses a monotonic session epoch guard to prevent cross-thread race conditions when switching threads mid-run.
 */
export function useAIChatHistory({
  agentId,
  contextKey = "",
  agent,
  onBeforeAbortRun,
  onThreadHydrated,
  onActiveThreadDeleted,
}: {
  agentId: string;
  contextKey?: string;
  agent: unknown;
  onBeforeAbortRun?: () => void;
  onThreadHydrated?: () => void;
  onActiveThreadDeleted?: () => void;
}) {
  const { isAuthenticated } = useAuth();
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [restoredSuggestions, setRestoredSuggestions] = useState<FollowUpSuggestionItem[]>([]);

  const activeThreadIdRef = useRef<string | null>(null);
  const pendingTurnRef = useRef<PendingTurn | null>(null);
  const sessionEpochRef = useRef(0);
  const scopeKeyRef = useRef(`${agentId}|${contextKey}`);
  const saveMutation = useSaveChatTurnMutation();

  const updateActiveThreadId = useCallback((nextId: string | null) => {
    activeThreadIdRef.current = nextId;
    setActiveThreadId(nextId);
  }, []);

  // Reset active thread state if agentId or contextKey (e.g. courseId) changes while mounted
  useEffect(() => {
    const nextScope = `${agentId}|${contextKey}`;
    if (scopeKeyRef.current === nextScope) return;
    scopeKeyRef.current = nextScope;
    sessionEpochRef.current += 1;
    pendingTurnRef.current = null;
    activeThreadIdRef.current = null;
    setActiveThreadId(null);
    setRestoredSuggestions([]);
  }, [agentId, contextKey]);

  const markPendingTurn = useCallback((userMessage: string, files: ChatAttachment[] = []) => {
    setRestoredSuggestions([]);
    pendingTurnRef.current = {
      userMessage: userMessage.trim(),
      userAttachments: files.map((file) => ({
        filename: file.filename,
        mediaType: file.mimeType,
        kind: file.kind === "image" ? "image" : "file",
      })),
    };
  }, []);

  const persistCompletedTurn = useCallback(async (): Promise<CompletedTurnInfo | null> => {
    const pending = pendingTurnRef.current;
    if (!pending) return null;

    const myEpoch = sessionEpochRef.current;
    const agentObj = agent as AgentLike | null | undefined;
    const msgs = agentObj?.messages ?? [];

    let lastUserIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "user") {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) {
      pendingTurnRef.current = null;
      return null;
    }

    const tailMessages = msgs.slice(lastUserIdx + 1);
    const assistantParts: string[] = [];
    for (const msg of tailMessages) {
      if (msg.role === "assistant") {
        const text = getMessageText(msg.content).trim();
        if (text) assistantParts.push(text);
      }
    }

    const assistantMessage =
      assistantParts.join("\n\n").trim() || summarizeToolOnlyTurn(tailMessages);
    pendingTurnRef.current = null;
    if (!assistantMessage) {
      return null;
    }

    if (!isAuthenticated) {
      return {
        threadId: "",
        userMessage: pending.userMessage,
        assistantMessage,
      };
    }

    const isNewThread = !activeThreadIdRef.current;
    let resolvedThreadId = activeThreadIdRef.current ?? "";

    try {
      const res = await saveMutation.mutateAsync({
        threadId: resolvedThreadId,
        agentId,
        contextKey,
        userMessage: pending.userMessage,
        assistantMessage,
        userAttachments: pending.userAttachments,
      });
      if (res.thread?.id) {
        resolvedThreadId = res.thread.id;
        // Guard against race: only bind activeThreadId if user has not switched/reset threads
        if (sessionEpochRef.current === myEpoch) {
          updateActiveThreadId(res.thread.id);
        }
        if (isNewThread) {
          void fetch("/api/ai/chat-title", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              threadId: res.thread.id,
              userMessage: pending.userMessage.slice(0, 500),
              assistantMessage: assistantMessage.slice(0, 700),
            }),
            keepalive: true,
          }).catch(() => {
            // Best-effort background title request
          });
        }
      }
    } catch {
      // Best-effort persistence: never disrupt the live conversation on transient DB error
    }

    // If the user switched threads or cleared chat while saving, skip triggering stale suggestions
    if (sessionEpochRef.current !== myEpoch) {
      return null;
    }

    return {
      threadId: resolvedThreadId,
      userMessage: pending.userMessage,
      assistantMessage,
    };
  }, [agent, agentId, contextKey, isAuthenticated, saveMutation, updateActiveThreadId]);

  const selectThread = useCallback(
    async (thread: ChatThreadItem) => {
      const agentObj = agent as AgentLike | null | undefined;
      if (!agentObj) return;

      // Immediately advance epoch, cancel pending turn, and mark intentional abort before stopping run
      sessionEpochRef.current += 1;
      const myEpoch = sessionEpochRef.current;
      pendingTurnRef.current = null;
      setIsLoadingThread(true);

      try {
        if (agentObj.isRunning && typeof agentObj.abortRun === "function") {
          onBeforeAbortRun?.();
          agentObj.abortRun();
        }
        const { thread: fetchedThread, messages } = await fetchChatThreadMessages(thread.id);
        // Discard stale fetch if another thread selection or New Chat happened in the meantime
        if (sessionEpochRef.current !== myEpoch) return;

        const hydrated = messages
          .filter(
            (msg) => msg.role === ChatMessageRole.USER || msg.role === ChatMessageRole.ASSISTANT,
          )
          .map((msg) => {
            const role = msg.role === ChatMessageRole.USER ? "user" : "assistant";
            let content = msg.content;
            if (role === "user" && msg.attachments && msg.attachments.length > 0) {
              const names = msg.attachments
                .map((att) => att.filename)
                .filter(Boolean)
                .join(", ");
              if (names) {
                content = content
                  ? `[Tệp đính kèm: ${names}]\n${content}`
                  : `[Tệp đính kèm: ${names}]`;
              }
            }
            return {
              id: msg.id,
              role,
              content,
            };
          });

        if (typeof agentObj.reset === "function") {
          agentObj.reset();
        }
        if (typeof agentObj.setMessages === "function") {
          agentObj.setMessages(hydrated);
        }
        updateActiveThreadId(thread.id);
        const savedSuggestions: FollowUpSuggestionItem[] = (fetchedThread?.lastSuggestions ?? [])
          .filter((item) => item.title?.trim() && item.message?.trim())
          .slice(0, 3)
          .map((item) => ({ title: item.title.trim(), message: item.message.trim() }));
        setRestoredSuggestions(savedSuggestions);
        onThreadHydrated?.();
      } catch {
        // Keep current thread untouched if fetch fails
      } finally {
        if (sessionEpochRef.current === myEpoch) {
          setIsLoadingThread(false);
        }
      }
    },
    [agent, onBeforeAbortRun, onThreadHydrated, updateActiveThreadId],
  );

  const resetHistorySession = useCallback(() => {
    sessionEpochRef.current += 1;
    pendingTurnRef.current = null;
    setRestoredSuggestions([]);
    updateActiveThreadId(null);
  }, [updateActiveThreadId]);

  const handleDeletedThread = useCallback(
    (deletedThreadId: string) => {
      if (activeThreadIdRef.current === deletedThreadId) {
        sessionEpochRef.current += 1;
        pendingTurnRef.current = null;
        setRestoredSuggestions([]);
        updateActiveThreadId(null);
        onActiveThreadDeleted?.();
      }
    },
    [onActiveThreadDeleted, updateActiveThreadId],
  );

  return {
    activeThreadId,
    isLoadingThread,
    restoredSuggestions,
    markPendingTurn,
    persistCompletedTurn,
    selectThread,
    resetHistorySession,
    handleDeletedThread,
  };
}
