"use client";

import { Suspense, useState, useMemo, useCallback, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  CopilotChatConfigurationProvider,
  CopilotChatToolCallsView,
  useAgent,
  useCopilotKit,
  useRenderActivityMessage,
  type ActivityMessage,
  type AssistantMessage,
} from "@copilotkit/react-core/v2";
import {
  Sparkles,
  X,
  BotMessageSquare,
  MessageSquarePlus,
  AlertCircle,
  RotateCcw,
  PanelRight,
  PictureInPicture2,
  Maximize2,
} from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Dialog } from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { AssistantMessageItem } from "@/components/ai/AssistantMessageItem";
import { AIChatComposer } from "@/components/ai/AIChatComposer";
import { AIChatHistoryPopover } from "@/components/ai/AIChatHistoryPopover";
import { UserMessageContent } from "@/components/ai/UserMessageContent";
import { AIThinkingIndicator, isAgentThinking } from "@/components/ai/AIChatStatusControls";
import { useDynamicFollowUpSuggestions } from "@/components/ai/tools/useFollowUpSuggestionsTool";
import { getMessageText } from "@/components/ai/utils";
import { buildUserMessageContent, type ChatAttachment } from "@/lib/ai_attachments";
import {
  buildPageContextBlock,
  clearUserActivityEvents,
  drainUserActivityEvents,
  getCurrentFullUrl,
  prependPageContextBlock,
  useTrackUserActivity,
} from "@/lib/ai_activity_buffer";
import { setAutoApproveWrites, useAutoApproveWrites } from "@/lib/ai_auto_approve_store";
import { useAIChatHistory } from "@/hooks/useAIChatHistory";
import { useScrollEdgeFade } from "@/hooks/useScrollEdgeFade";
import { cn } from "@/lib/utils";

const CHAT_VIEW_MODE_STORAGE_KEY = "lms_ai_chat_mode";
const SIDEBAR_WIDTH_STORAGE_KEY = "lms_ai_sidebar_width";
const DEFAULT_SIDEBAR_WIDTH_PX = 400;
const MIN_SIDEBAR_WIDTH_PX = 360;
const MAX_SIDEBAR_WIDTH_PX = 560;

type ChatViewMode = "floating" | "sidebar";

function clampSidebarWidth(width: number): number {
  const viewportCap =
    typeof window !== "undefined"
      ? Math.max(MIN_SIDEBAR_WIDTH_PX, Math.floor(window.innerWidth * 0.45))
      : MAX_SIDEBAR_WIDTH_PX;
  const effectiveMax = Math.min(MAX_SIDEBAR_WIDTH_PX, viewportCap);
  return Math.min(effectiveMax, Math.max(MIN_SIDEBAR_WIDTH_PX, Math.round(width)));
}

function readStoredViewMode(): ChatViewMode {
  if (typeof window === "undefined") return "floating";
  try {
    return window.localStorage.getItem(CHAT_VIEW_MODE_STORAGE_KEY) === "sidebar"
      ? "sidebar"
      : "floating";
  } catch {
    return "floating";
  }
}

function readStoredSidebarWidth(): number {
  if (typeof window === "undefined") return DEFAULT_SIDEBAR_WIDTH_PX;
  try {
    const raw = Number(window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_SIDEBAR_WIDTH_PX && raw <= MAX_SIDEBAR_WIDTH_PX) {
      return Math.round(raw);
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_SIDEBAR_WIDTH_PX;
}

/**
 * Isolated `<Suspense>` child using `useSearchParams()` so same-pathname query transitions
 * (e.g. `/billing?tab=orders` → `/billing?tab=financial-aid`) are tracked reliably without
 * blocking SSR/PPR on the parent shell.
 */
function UrlActivityTracker({ pathname }: { pathname: string }) {
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const fullUrl = search ? `${pathname}?${search}` : pathname;
  useTrackUserActivity(fullUrl);
  return null;
}

export interface AIChatbotShellProps {
  agentId: string;
  title: string;
  welcomeTitle: string;
  welcomeDescription: string;
  suggestions: readonly string[];
  contextChip?: string | null;
  dynamicPageContext?: unknown;
  placeholder?: string;
  tooltipLabel?: string;
}

/**
 * Unified floating-bubble + dockable right-sidebar chat UI shell for the `default` agent
 * across Consumer, Studio, Org, and Admin workspaces.
 */
export function AIChatbotShell(props: AIChatbotShellProps) {
  return (
    <CopilotChatConfigurationProvider agentId={props.agentId}>
      <AIChatbotShellInner {...props} />
    </CopilotChatConfigurationProvider>
  );
}

function AIChatbotShellInner({
  agentId,
  title,
  welcomeTitle,
  welcomeDescription,
  suggestions,
  contextChip,
  dynamicPageContext,
  placeholder = "Hỏi tôi bất cứ điều gì…",
  tooltipLabel,
}: AIChatbotShellProps) {
  const pathname = usePathname() || "/";
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ChatViewMode>(() => readStoredViewMode());
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => readStoredSidebarWidth());
  const [isResizing, setIsResizing] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const autoApproveWrites = useAutoApproveWrites(agentId);
  const { followUpSuggestions, generateFollowUpSuggestions, clearFollowUpSuggestions } =
    useDynamicFollowUpSuggestions();
  const [sessionStartIndex, setSessionStartIndex] = useState(0);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null);
  const [hasSentInSession, setHasSentInSession] = useState(false);

  const {
    scrollRef: messagesContainerRef,
    canScrollUp,
    canScrollDown,
    handleScroll: handleEdgeFadeScroll,
  } = useScrollEdgeFade<HTMLDivElement>();
  const lastUserMessageRef = useRef<HTMLDivElement>(null);
  const wasAbortedRef = useRef(false);
  const scrollModeRef = useRef<"pin-user" | "bottom-instant">("pin-user");
  const lastSentUrlRef = useRef<string | null>(null);
  const lastSentPageDataSigRef = useRef<string>("");

  const handleMessagesScroll = useCallback(() => {
    handleEdgeFadeScroll();
  }, [handleEdgeFadeScroll]);

  const { agent } = useAgent({ agentId });
  const { copilotkit } = useCopilotKit();
  const { renderActivityMessage } = useRenderActivityMessage();

  const clearChatUiState = useCallback(() => {
    setSessionStartIndex(0);
    setChatError(null);
    setLastFailedPrompt(null);
    setInputValue("");
    setAttachments([]);
    clearFollowUpSuggestions();
    setExpandedActivityId(null);
  }, [clearFollowUpSuggestions]);

  const handleThreadHydrated = useCallback(() => {
    scrollModeRef.current = "bottom-instant";
    setHasSentInSession(false);
    lastSentUrlRef.current = null;
    lastSentPageDataSigRef.current = "";
    clearUserActivityEvents();
    clearChatUiState();
  }, [clearChatUiState]);

  const {
    activeThreadId,
    isLoadingThread,
    restoredSuggestions,
    markPendingTurn,
    persistCompletedTurn,
    selectThread,
    resetHistorySession,
    handleDeletedThread,
  } = useAIChatHistory({
    agentId,
    agent,
    onBeforeAbortRun: () => {
      wasAbortedRef.current = true;
    },
    onThreadHydrated: handleThreadHydrated,
    onActiveThreadDeleted: () => {
      if (agent) {
        const agentRec = agent as unknown as Record<string, unknown>;
        if (typeof agentRec.setMessages === "function") {
          (agentRec.setMessages as (msgs: unknown[]) => void)([]);
        }
        if (typeof agentRec.reset === "function") {
          (agentRec.reset as () => void)();
        }
      }
      setHasSentInSession(false);
      lastSentUrlRef.current = null;
      lastSentPageDataSigRef.current = "";
      clearUserActivityEvents();
      clearChatUiState();
      setAutoApproveWrites(agentId, false);
    },
  });

  const agentMessages = agent?.messages;
  const displayMessages = useMemo(() => {
    if (!agentMessages) return [];
    return agentMessages.slice(sessionStartIndex);
  }, [agentMessages, sessionStartIndex]);

  const expandedActivityMessage = useMemo(() => {
    if (!expandedActivityId) return null;
    const found = displayMessages.find(
      (msg) => msg.id === expandedActivityId && (msg.role as string) === "activity",
    );
    return (found as ActivityMessage | undefined) ?? null;
  }, [displayMessages, expandedActivityId]);

  const showThinking = useMemo(
    () => isAgentThinking(displayMessages, Boolean(agent?.isRunning)),
    [agent?.isRunning, displayMessages],
  );

  const runAgentSafely = useCallback(
    async (promptForRetry: string) => {
      if (!agent || !copilotkit) return;
      wasAbortedRef.current = false;
      setChatError(null);
      setLastFailedPrompt(null);

      try {
        await copilotkit.runAgent({ agent });
        if (wasAbortedRef.current) return;
        const latestMessages = agent.messages ?? [];
        const tail = latestMessages[latestMessages.length - 1];
        const hasVisibleReply =
          tail &&
          (tail.role === "assistant" || (tail.role as string) === "activity") &&
          ((tail.role as string) === "activity" ||
            getMessageText(tail.content).trim().length > 0 ||
            (Array.isArray((tail as AssistantMessage).toolCalls) &&
              ((tail as AssistantMessage).toolCalls?.length ?? 0) > 0));
        if (tail?.role === "user" || (tail?.role === "assistant" && !hasVisibleReply)) {
          setLastFailedPrompt(promptForRetry);
          setChatError("Trợ lý AI chưa thể phản hồi lúc này. Vui lòng thử lại.");
        } else {
          const completed = await persistCompletedTurn();
          if (completed) {
            void generateFollowUpSuggestions({
              threadId: completed.threadId,
              lastUserMessage: completed.userMessage,
              lastAssistantMessage: completed.assistantMessage,
            });
          }
        }
      } catch (err) {
        if (wasAbortedRef.current) return;
        const msg = err instanceof Error ? err.message : "";
        const isAuthError = msg.includes("401") || msg.toLowerCase().includes("unauthorized");
        const isForbiddenError = msg.includes("403") || msg.toLowerCase().includes("forbidden");
        setLastFailedPrompt(promptForRetry);
        setChatError(
          isAuthError
            ? "Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang hoặc đăng nhập lại."
            : isForbiddenError
              ? "Tài khoản không có quyền sử dụng trợ lý cho không gian này."
              : "Không thể kết nối với Trợ lý AI. Vui lòng thử lại.",
        );
      }
    },
    [agent, copilotkit, generateFollowUpSuggestions, persistCompletedTurn],
  );

  const sendMessage = useCallback(
    async (text: string, files: ChatAttachment[] = []) => {
      const trimmed = text.trim();
      if ((!trimmed && files.length === 0) || !agent || !copilotkit || agent.isRunning) return;

      const currentUrl = getCurrentFullUrl() || pathname;
      const recentEvents = drainUserActivityEvents();
      let pageDataSig = "";
      if (dynamicPageContext !== undefined && dynamicPageContext !== null) {
        try {
          pageDataSig = JSON.stringify(dynamicPageContext);
        } catch {
          pageDataSig = "";
        }
      }

      const urlChanged = lastSentUrlRef.current !== currentUrl;
      const pageDataChanged = pageDataSig !== lastSentPageDataSigRef.current;
      let textForAgent = trimmed;

      if (urlChanged || recentEvents.length > 0 || pageDataChanged) {
        const block = buildPageContextBlock({
          currentUrl,
          recentEvents,
          pageData: pageDataChanged ? dynamicPageContext : undefined,
        });
        textForAgent = prependPageContextBlock(trimmed, block);
        lastSentUrlRef.current = currentUrl;
        lastSentPageDataSigRef.current = pageDataSig;
      }

      const content = buildUserMessageContent(textForAgent, files);
      scrollModeRef.current = "pin-user";
      setHasSentInSession(true);
      markPendingTurn(trimmed, files);
      agent.addMessage({
        id: crypto.randomUUID(),
        role: "user",
        content,
      } as Parameters<typeof agent.addMessage>[0]);
      setInputValue("");
      setAttachments([]);
      clearFollowUpSuggestions();

      await runAgentSafely(trimmed || "Phân tích tệp đính kèm");
    },
    [
      agent,
      clearFollowUpSuggestions,
      copilotkit,
      dynamicPageContext,
      markPendingTurn,
      pathname,
      runAgentSafely,
    ],
  );

  const handleStop = useCallback(() => {
    if (!agent?.isRunning) return;
    wasAbortedRef.current = true;
    agent.abortRun();
  }, [agent]);

  const handleRetry = useCallback(async () => {
    if (!lastFailedPrompt || !agent || agent.isRunning) return;
    const lastMsg = displayMessages[displayMessages.length - 1];

    if (lastMsg?.role === "user") {
      await runAgentSafely(lastFailedPrompt);
    } else {
      await sendMessage(lastFailedPrompt);
    }
  }, [agent, displayMessages, lastFailedPrompt, runAgentSafely, sendMessage]);

  const handleNewChat = useCallback(() => {
    if (agent) {
      if (agent.isRunning) {
        wasAbortedRef.current = true;
        agent.abortRun();
      }
      const agentRec = agent as unknown as Record<string, unknown>;
      if (typeof agentRec.setMessages === "function") {
        (agentRec.setMessages as (msgs: unknown[]) => void)([]);
      }
      if (typeof agentRec.reset === "function") {
        (agentRec.reset as () => void)();
      }
    }
    resetHistorySession();
    setHasSentInSession(false);
    lastSentUrlRef.current = null;
    lastSentPageDataSigRef.current = "";
    clearUserActivityEvents();
    clearChatUiState();
    setAutoApproveWrites(agentId, false);
  }, [agent, agentId, clearChatUiState, resetHistorySession]);

  const isDockedOpen = isOpen && viewMode === "sidebar";

  const handleToggleViewMode = useCallback(() => {
    setViewMode((prev) => {
      const next: ChatViewMode = prev === "floating" ? "sidebar" : "floating";
      try {
        window.localStorage.setItem(CHAT_VIEW_MODE_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const resizeCleanupRef = useRef<(() => void) | null>(null);

  const handleResizePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    resizeCleanupRef.current?.();
    setIsResizing(true);
    document.documentElement.setAttribute("data-ai-sidebar-resizing", "true");
    document.body.style.userSelect = "none";

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const nextWidth = clampSidebarWidth(window.innerWidth - moveEvent.clientX);
      setSidebarWidth(nextWidth);
      document.documentElement.style.setProperty("--ai-sidebar-width", `${nextWidth}px`);
    };

    const cleanup = () => {
      setIsResizing(false);
      document.documentElement.removeAttribute("data-ai-sidebar-resizing");
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      resizeCleanupRef.current = null;
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      const finalWidth = clampSidebarWidth(window.innerWidth - upEvent.clientX);
      setSidebarWidth(finalWidth);
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(finalWidth));
      } catch {
        // Ignore storage write errors
      }
      cleanup();
    };

    const handlePointerCancel = () => {
      cleanup();
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
  }, []);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
    };
  }, []);

  const handleResetSidebarWidth = useCallback(() => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH_PX);
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(DEFAULT_SIDEBAR_WIDTH_PX));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    if (isDockedOpen) {
      document.documentElement.style.setProperty("--ai-sidebar-width", `${sidebarWidth}px`);
    } else {
      document.documentElement.style.setProperty("--ai-sidebar-width", "0px");
    }
    return () => {
      document.documentElement.style.setProperty("--ai-sidebar-width", "0px");
      document.documentElement.removeAttribute("data-ai-sidebar-resizing");
      document.body.style.userSelect = "";
    };
  }, [isDockedOpen, sidebarWidth]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || expandedActivityId) return;
      if (document.querySelector('[role="dialog"]')) return;
      setIsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, expandedActivityId]);

  const lastUserMsgIndex = useMemo(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      if (displayMessages[i].role === "user") return i;
    }
    return -1;
  }, [displayMessages]);

  const lastUserMsgId = lastUserMsgIndex >= 0 ? displayMessages[lastUserMsgIndex]?.id : undefined;

  useEffect(() => {
    if (!isOpen || !lastUserMsgId) return;
    const container = messagesContainerRef.current;
    if (!container) return;
    const mode = scrollModeRef.current;
    const frameId = requestAnimationFrame(() => {
      if (mode === "bottom-instant") {
        container.scrollTo({
          top: container.scrollHeight,
          behavior: "instant",
        });
        handleEdgeFadeScroll();
      } else {
        const target = lastUserMessageRef.current;
        if (!target) return;
        container.scrollTo({
          top: Math.max(0, target.offsetTop - 24),
          behavior: "smooth",
        });
      }
    });
    return () => cancelAnimationFrame(frameId);
  }, [lastUserMsgId, isOpen, viewMode, messagesContainerRef, handleEdgeFadeScroll]);

  const handleScrollToBottom = useCallback(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  }, [messagesContainerRef]);

  const effectiveFollowUpSuggestions =
    followUpSuggestions.length > 0 ? followUpSuggestions : restoredSuggestions;

  const launcherLabel = tooltipLabel || title;

  return (
    <div
      data-ai-ignore="true"
      className={
        isDockedOpen
          ? "fixed inset-y-0 right-0 z-widget flex pointer-events-auto max-w-full"
          : "fixed bottom-6 right-6 z-widget flex flex-col items-end pointer-events-auto"
      }
    >
      <Suspense fallback={null}>
        <UrlActivityTracker pathname={pathname} />
      </Suspense>
      {/* Chat Panel (Floating Popup or Docked Right Sidebar — single tree preserves session) */}
      {isOpen && (
        <section
          aria-label={title}
          style={isDockedOpen ? { width: `min(100vw, ${sidebarWidth}px)` } : undefined}
          className={
            isDockedOpen
              ? "relative h-dvh w-full bg-surface-container-lowest border-l border-outline-variant/40 shadow-xl lg:shadow-none flex flex-col overflow-hidden overscroll-contain transition-colors duration-[200ms] ease-m3-emphasized animate-slide-in-right"
              : "mb-3 w-90 sm:w-100 max-w-[calc(100vw-2rem)] h-130 max-h-[calc(100dvh-9rem)] bg-surface-container-lowest border border-outline-variant/30 rounded-3xl shadow-2xl flex flex-col overflow-hidden overscroll-contain transition-colors duration-[200ms] ease-m3-emphasized origin-bottom-right animate-scale-up"
          }
        >
          {/* Left-edge Resize Handle (Desktop Docked Mode) */}
          {isDockedOpen && (
            <div
              onPointerDown={handleResizePointerDown}
              onDoubleClick={handleResetSidebarWidth}
              title="Kéo để thay đổi độ rộng (nhấp đúp để đặt lại)"
              className={cn(
                "hidden sm:block absolute inset-y-0 left-0 w-1.5 z-10 cursor-col-resize transition-colors",
                isResizing ? "bg-primary/50" : "hover:bg-primary/30",
              )}
              aria-hidden="true"
            />
          )}

          {/* Header Bar */}
          <div className="min-h-12 px-4 py-2 bg-surface-container-lowest flex flex-col justify-center shrink-0 relative z-20 gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="size-4 text-primary shrink-0" aria-hidden="true" />
                <h3 className="font-bold text-sm text-on-surface truncate">{title}</h3>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <IconButton
                  type="button"
                  variant="standard"
                  size="xs"
                  onClick={handleNewChat}
                  title="Tạo cuộc trò chuyện mới"
                  aria-label="Tạo cuộc trò chuyện mới"
                >
                  <MessageSquarePlus className="size-4" aria-hidden="true" />
                </IconButton>
                <AIChatHistoryPopover
                  agentId={agentId}
                  activeThreadId={activeThreadId}
                  isLoadingThread={isLoadingThread}
                  onSelectThread={(thread) => void selectThread(thread)}
                  onDeletedThread={handleDeletedThread}
                />
                <span
                  className="h-4 w-px bg-outline-variant/45 mx-0.5 shrink-0"
                  aria-hidden="true"
                />
                <IconButton
                  type="button"
                  variant="standard"
                  size="xs"
                  onClick={handleToggleViewMode}
                  title={viewMode === "sidebar" ? "Thu về cửa sổ nổi" : "Ghim thành thanh bên phải"}
                  aria-label={
                    viewMode === "sidebar" ? "Thu về cửa sổ nổi" : "Ghim thành thanh bên phải"
                  }
                >
                  {viewMode === "sidebar" ? (
                    <PictureInPicture2 className="size-4" aria-hidden="true" />
                  ) : (
                    <PanelRight className="size-4" aria-hidden="true" />
                  )}
                </IconButton>
                <IconButton
                  type="button"
                  variant="standard"
                  size="xs"
                  onClick={() => setIsOpen(false)}
                  title={`Đóng ${title}`}
                  aria-label={`Đóng ${title}`}
                >
                  <X className="size-4" aria-hidden="true" />
                </IconButton>
              </div>
            </div>

            {contextChip && (
              <div className="flex items-center">
                <span className="inline-flex items-center max-w-full truncate rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground border border-border">
                  {contextChip}
                </span>
              </div>
            )}

            <div
              className={cn(
                "absolute top-full inset-x-0 h-6 bg-gradient-to-b from-surface-container-lowest via-surface-container-lowest/80 to-transparent pointer-events-none z-20 transition-opacity duration-200",
                canScrollUp ? "opacity-100" : "opacity-0",
              )}
              aria-hidden="true"
            />
          </div>

          {/* Messages Area */}
          <div
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            role="log"
            aria-live="polite"
            aria-label={`Nội dung cuộc trò chuyện với ${title}`}
            className="relative flex-1 overflow-y-auto p-4 space-y-4 bg-surface-container-lowest scrollbar-none"
          >
            {displayMessages && displayMessages.length > 0 ? (
              (() => {
                const renderMessageNode = (msg: (typeof displayMessages)[number], idx: number) => {
                  if (msg.role === "user") {
                    return (
                      <div
                        key={msg.id}
                        ref={idx === lastUserMsgIndex ? lastUserMessageRef : undefined}
                        className="flex flex-col items-end w-full my-1"
                      >
                        <div className="text-sm px-3.5 py-2 max-w-[85%] rounded-2xl bg-primary-container text-on-primary-container rounded-tr-xs font-medium border border-primary/15 shadow-2xs">
                          <UserMessageContent content={msg.content} />
                        </div>
                      </div>
                    );
                  }

                  const roleStr = msg.role as string;

                  if (roleStr === "activity") {
                    const isExpanded = expandedActivityId === msg.id;
                    const renderedActivity = isExpanded
                      ? null
                      : renderActivityMessage(msg as ActivityMessage);
                    if (!isExpanded && !renderedActivity) return null;
                    return (
                      <div key={msg.id} className="w-full flex flex-col gap-1.5 my-1">
                        <div className="w-full rounded-2xl overflow-hidden border border-outline-variant/35 bg-surface-container-lowest">
                          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-outline-variant/25 bg-surface-container-low/60">
                            <span className="text-xs font-medium text-on-surface-variant truncate">
                              Trực quan hóa tương tác
                            </span>
                            <Button
                              type="button"
                              variant="text"
                              size="xs"
                              onClick={() => setExpandedActivityId(msg.id)}
                              leadingIcon={<Maximize2 className="size-3.5" aria-hidden="true" />}
                              title="Phóng to toàn khung"
                              aria-label="Phóng to trực quan hóa tương tác"
                            >
                              Phóng to
                            </Button>
                          </div>
                          {isExpanded ? (
                            <p className="px-3 py-4 text-xs text-center text-on-surface-variant">
                              Đang mở ở chế độ phóng to…
                            </p>
                          ) : (
                            <div className="w-full">{renderedActivity}</div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (roleStr !== "assistant") return null;

                  const assistantMsg = msg as AssistantMessage;
                  const rawText = getMessageText(assistantMsg.content).trim();
                  const hasToolCalls =
                    Array.isArray(assistantMsg.toolCalls) && assistantMsg.toolCalls.length > 0;

                  if (!rawText && !hasToolCalls) return null;

                  const isLastAssistantMsg = idx === displayMessages.length - 1;
                  const isStreaming = Boolean(agent?.isRunning && isLastAssistantMsg);

                  return (
                    <div key={assistantMsg.id} className="w-full flex flex-col gap-1.5 my-1">
                      {rawText && <AssistantMessageItem text={rawText} isStreaming={isStreaming} />}
                      {hasToolCalls && (
                        <CopilotChatToolCallsView message={assistantMsg} messages={agentMessages} />
                      )}
                    </div>
                  );
                };

                const splitIdx = lastUserMsgIndex >= 0 ? lastUserMsgIndex : 0;
                const priorMessages = displayMessages.slice(0, splitIdx);
                const latestTurnMessages = displayMessages.slice(splitIdx);

                return (
                  <>
                    {priorMessages.map((msg, idx) => renderMessageNode(msg, idx))}
                    <div
                      className={cn(
                        "flex flex-col gap-4",
                        hasSentInSession && "min-h-[calc(100%+16px)]",
                        priorMessages.length > 0 && "pt-6",
                      )}
                    >
                      {latestTurnMessages.map((msg, offset) =>
                        renderMessageNode(msg, splitIdx + offset),
                      )}
                      <AIThinkingIndicator visible={showThinking} />
                      {chatError && (
                        <div
                          role="alert"
                          className="rounded-xl bg-destructive/10 border border-destructive/25 p-2.5 flex items-start justify-between gap-2 text-xs text-destructive"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <AlertCircle className="size-4 shrink-0 mt-0.5" aria-hidden="true" />
                            <span className="leading-relaxed">{chatError}</span>
                          </div>
                          {lastFailedPrompt && (
                            <Button
                              type="button"
                              variant="tonal"
                              size="xs"
                              onClick={handleRetry}
                              leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                              className="shrink-0 h-7"
                            >
                              Thử lại
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()
            ) : (
              /* Empty Chat Welcome Screen & Centered Suggestion Chips */
              <div className="h-full flex flex-col items-center justify-center text-center p-6 my-auto">
                <div
                  className="size-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-3"
                  aria-hidden="true"
                >
                  <Sparkles aria-hidden="true" className="size-6" />
                </div>
                <h3 className="text-base font-semibold text-on-surface mb-1">{welcomeTitle}</h3>
                <p className="text-xs text-on-surface-variant max-w-xs leading-relaxed mb-6">
                  {welcomeDescription}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 w-full max-w-md">
                  {suggestions.map((prompt) => (
                    <Chip
                      key={prompt}
                      type="button"
                      variant="suggestion"
                      elevation="elevated"
                      onClick={() => void sendMessage(prompt)}
                      className="max-w-full"
                    >
                      {prompt}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Shared Composer (Shift+Enter, Multimodal Attachments, Voice Input) */}
          <AIChatComposer
            value={inputValue}
            onChange={setInputValue}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            onSubmit={() => void sendMessage(inputValue, attachments)}
            onStop={handleStop}
            isRunning={Boolean(agent?.isRunning)}
            placeholder={placeholder}
            ariaLabel={`Nhập câu hỏi cho ${title}`}
            canScrollDown={canScrollDown}
            onScrollToBottom={handleScrollToBottom}
            followUpSuggestions={effectiveFollowUpSuggestions}
            onSelectSuggestion={(prompt) => void sendMessage(prompt)}
            autoApproveWrites={autoApproveWrites}
            onAutoApproveWritesChange={(enabled) => setAutoApproveWrites(agentId, enabled)}
          />
        </section>
      )}

      {/* Expanded Open Generative UI Modal */}
      <Dialog
        open={Boolean(expandedActivityMessage)}
        allowCopilot={false}
        onOpenChange={(open) => {
          if (!open) setExpandedActivityId(null);
        }}
      >
        <Dialog.Content data-ai-ignore="true" size="2xl" className="max-h-[85dvh] flex flex-col">
          <Dialog.Header>
            <Dialog.Title>Trực quan hóa tương tác</Dialog.Title>
          </Dialog.Header>
          <div className="flex-1 min-h-[60vh] overflow-y-auto">
            {expandedActivityMessage && renderActivityMessage(expandedActivityMessage)}
          </div>
        </Dialog.Content>
      </Dialog>

      {/* Floating Action Circular Button (hidden while docked open as right sidebar) */}
      {!isDockedOpen && (
        <div className="relative flex items-center">
          <Tooltip content={launcherLabel} side="left">
            <IconButton
              variant="filled"
              size="lg"
              onClick={() => setIsOpen((prev) => !prev)}
              className="size-14 relative"
              aria-label={launcherLabel}
            >
              {isOpen ? (
                <X
                  className="size-6 transform transition-transform duration-[200ms] ease-m3-emphasized"
                  aria-hidden="true"
                />
              ) : (
                <>
                  <BotMessageSquare className="size-7" aria-hidden="true" />
                  <span className="absolute top-1 right-1 size-3.5 bg-success border-2 border-background rounded-full" />
                </>
              )}
            </IconButton>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
