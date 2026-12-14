"use client";

import { useCallback, useRef, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { getMessageText } from "@/components/ai/utils";
import type { ChatAttachment } from "@/lib/ai_attachments";
import { fetchChatThreadMessages, useSaveChatTurnMutation } from "@/lib/queries/useAiChatQueries";
import { ChatMessageRole, type ChatThreadItem } from "@/gen/ai_chat/v1/ai_chat_pb";

interface PendingTurn {
  userMessage: string;
  userAttachments: Array<{ filename: string; mediaType: string; kind: string }>;
}

interface AgentLike {
  isRunning?: boolean;
  messages?: Array<{ id?: string; role: string; content?: unknown }>;
  abortRun?: () => void;
  setMessages?: (msgs: unknown[]) => void;
  reset?: () => void;
}

/**
 * Shared client controller for persisting & hydrating AI chat threads via PostgreSQL (AiChatService).
 * Used by both `AIChatbotShell` and `LearnPageAIChatbot`.
 */
export function useAIChatHistory({
  agentId,
  contextKey = "",
  agent,
  onThreadHydrated,
  onActiveThreadDeleted,
}: {
  agentId: string;
  contextKey?: string;
  agent: unknown;
  onThreadHydrated?: () => void;
  onActiveThreadDeleted?: () => void;
}) {
  const { isAuthenticated } = useAuth();
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [isLoadingThread, setIsLoadingThread] = useState(false);

  const activeThreadIdRef = useRef<string | null>(null);
  const pendingTurnRef = useRef<PendingTurn | null>(null);
  const saveMutation = useSaveChatTurnMutation();

  const updateActiveThreadId = useCallback((nextId: string | null) => {
    activeThreadIdRef.current = nextId;
    setActiveThreadId(nextId);
  }, []);

  const markPendingTurn = useCallback((userMessage: string, files: ChatAttachment[] = []) => {
    pendingTurnRef.current = {
      userMessage: userMessage.trim(),
      userAttachments: files.map((file) => ({
        filename: file.filename,
        mediaType: file.mimeType,
        kind: file.kind === "image" ? "image" : "file",
      })),
    };
  }, []);

  const persistCompletedTurn = useCallback(async () => {
    if (!isAuthenticated) {
      pendingTurnRef.current = null;
      return;
    }
    const pending = pendingTurnRef.current;
    if (!pending) return;

    const agentObj = agent as AgentLike | null | undefined;
    const msgs = agentObj?.messages ?? [];

    // Find the latest user message and gather assistant text replies emitted after it
    let lastUserIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "user") {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx < 0) {
      pendingTurnRef.current = null;
      return;
    }

    const assistantParts: string[] = [];
    for (let i = lastUserIdx + 1; i < msgs.length; i++) {
      if (msgs[i].role === "assistant") {
        const text = getMessageText(msgs[i].content).trim();
        if (text) assistantParts.push(text);
      }
    }

    const assistantMessage = assistantParts.join("\n\n").trim();
    if (!assistantMessage) {
      // Nothing to persist (e.g. failed or tool-only run); keep pending clear
      pendingTurnRef.current = null;
      return;
    }

    pendingTurnRef.current = null;
    const isNewThread = !activeThreadIdRef.current;

    try {
      const res = await saveMutation.mutateAsync({
        threadId: activeThreadIdRef.current ?? "",
        agentId,
        contextKey,
        userMessage: pending.userMessage,
        assistantMessage,
        userAttachments: pending.userAttachments,
      });
      if (res.thread?.id) {
        updateActiveThreadId(res.thread.id);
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
  }, [agent, agentId, contextKey, isAuthenticated, saveMutation, updateActiveThreadId]);

  const selectThread = useCallback(
    async (thread: ChatThreadItem) => {
      const agentObj = agent as AgentLike | null | undefined;
      if (!agentObj || isLoadingThread) return;

      setIsLoadingThread(true);
      try {
        if (agentObj.isRunning && typeof agentObj.abortRun === "function") {
          agentObj.abortRun();
        }
        const { messages } = await fetchChatThreadMessages(thread.id);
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
        pendingTurnRef.current = null;
        updateActiveThreadId(thread.id);
        onThreadHydrated?.();
      } catch {
        // Keep current thread untouched if fetch fails
      } finally {
        setIsLoadingThread(false);
      }
    },
    [agent, isLoadingThread, onThreadHydrated, updateActiveThreadId],
  );

  const resetHistorySession = useCallback(() => {
    pendingTurnRef.current = null;
    updateActiveThreadId(null);
  }, [updateActiveThreadId]);

  const handleDeletedThread = useCallback(
    (deletedThreadId: string) => {
      if (activeThreadIdRef.current === deletedThreadId) {
        pendingTurnRef.current = null;
        updateActiveThreadId(null);
        onActiveThreadDeleted?.();
      }
    },
    [onActiveThreadDeleted, updateActiveThreadId],
  );

  return {
    activeThreadId,
    isLoadingThread,
    markPendingTurn,
    persistCompletedTurn,
    selectThread,
    resetHistorySession,
    handleDeletedThread,
  };
}
