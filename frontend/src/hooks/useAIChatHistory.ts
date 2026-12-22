"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { getMessageText } from "@/components/ai/utils";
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
  toolCalls?: Array<{ id?: string; function?: { name?: string }; name?: string }>;
  toolCallId?: string;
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
  generateSandboxedUi: "Đã tạo trực quan hóa tương tác.",
  recommendVideoTimestamp: "Đã gợi ý mốc thời gian quan trọng trong video.",
  recommendSaveToNotes: "Đã đề xuất lưu ghi chú bài học.",
  list_dir: "Đã kiểm tra danh mục tài nguyên.",
  read_file: "Đã đọc tài liệu và dữ liệu liên quan.",
  grep_search: "Đã tìm kiếm thông tin trong hệ thống.",
};

interface CarriedConversation {
  agent: unknown;
  userId: string;
  threadId: string | null;
  messages: Array<{ id?: string; role: string; content: unknown }>;
}

/**
 * Conversation shown by the assistant surface that was last hidden. In-app navigation swaps
 * the floating assistant for the lesson player's one (or back), and CopilotKit replaces its
 * provisional agent after connecting: both would otherwise drop the messages.
 * In memory only, so a reload starts fresh.
 */
let carriedConversation: CarriedConversation | null = null;

/** A failed call must not be saved as "Đã tạo…", or the assistant later repeats that claim. */
function isFailedToolResult(content: unknown): boolean {
  const text = getMessageText(content).trim();
  return /^\s*(error|lỗi)\b/i.test(text) || /"(success|ok)"\s*:\s*false|"error"\s*:/.test(text);
}

function summarizeToolOnlyTurn(tailMessages: AgentMessageLike[]): string {
  const summaries: string[] = [];
  let hasActivity = false;
  let hasAnyTool = false;
  let hasFailedTool = false;
  const failedCallIds = new Set(
    tailMessages
      .filter((msg) => msg.role === "tool" && isFailedToolResult(msg.content))
      .map((msg) => msg.toolCallId),
  );

  for (const msg of tailMessages) {
    if (msg.role === "activity") {
      hasActivity = true;
    }
    if (msg.role === "assistant" && Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0) {
      for (const tc of msg.toolCalls) {
        if (tc.id && failedCallIds.has(tc.id)) {
          hasFailedTool = true;
          continue;
        }
        hasAnyTool = true;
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
  if (hasFailedTool) return "Thao tác chưa thực hiện được.";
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
  const { isAuthenticated, userId } = useAuth();
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [restoredSuggestions, setRestoredSuggestions] = useState<string[]>([]);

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
        setRestoredSuggestions(fetchedThread?.lastSuggestions ?? []);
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

  useEffect(() => {
    const agentObj = agent as AgentLike | null | undefined;
    if (!agentObj || !userId) return;

    const carried = carriedConversation;
    if (
      carried &&
      carried.userId === userId &&
      carried.agent !== agent &&
      carried.messages.length > 0 &&
      !agentObj.isRunning &&
      !pendingTurnRef.current
    ) {
      agentObj.setMessages?.(carried.messages);
      updateActiveThreadId(carried.threadId);
    }

    return () => {
      carriedConversation = {
        agent,
        userId,
        threadId: activeThreadIdRef.current,
        // Text only: a tool call cut off by the navigation has no result and would be rejected.
        messages: (agentObj.messages ?? [])
          .filter((msg) => msg.role === "user" || msg.role === "assistant")
          .filter((msg) => msg.role === "user" || getMessageText(msg.content).trim())
          .map(({ id, role, content }) => ({ id, role, content })),
      };
    };
  }, [agent, updateActiveThreadId, userId]);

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
