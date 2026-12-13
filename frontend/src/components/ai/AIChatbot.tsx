"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  CopilotChatToolCallsView,
  useAgent,
  useAgentContext,
  useCopilotKit,
  type AssistantMessage,
} from "@copilotkit/react-core/v2";
import { useRouter, usePathname } from "next/navigation";
import {
  Sparkles,
  X,
  BotMessageSquare,
  MessageSquarePlus,
  ArrowUp,
  AlertCircle,
  RotateCcw,
  PanelRight,
  PictureInPicture2,
} from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Tooltip } from "@/components/ui/Tooltip";
import { AssistantMessageItem } from "@/components/ai/AssistantMessageItem";
import {
  AIStopButton,
  AIThinkingIndicator,
  isAgentThinking,
} from "@/components/ai/AIChatStatusControls";
import { useAskUserTool } from "@/components/ai/tools/useAskUserTool";
import { useScreenTools } from "@/components/ai/tools/useScreenTools";
import {
  useNavigationTools,
  type NavigationValidationResult,
} from "@/components/ai/tools/useNavigationTools";
import { useLmsDomainTools } from "@/components/ai/tools/useLmsDomainTools";
import { getMessageText } from "@/components/ai/utils";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";
import { useActivePageContext } from "@/lib/ai_page_context_store";
import { InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useInstructorCoursesQuery,
  useMyInvitationsQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";

import { CopilotProvider } from "@/components/providers/CopilotProvider";
import { useScrollEdgeFade } from "@/hooks/useScrollEdgeFade";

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

const WELCOME_SUGGESTIONS = [
  "Gợi ý khóa học phù hợp cho tôi",
  "Hướng dẫn nộp đơn Hỗ trợ tài chính",
  "Tìm khóa học về AI & Machine Learning",
] as const;

export function AIChatbot() {
  return (
    <CopilotProvider>
      <AIChatbotPanel />
    </CopilotProvider>
  );
}

function AIChatbotPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ChatViewMode>(() => readStoredViewMode());
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => readStoredSidebarWidth());
  const [isResizing, setIsResizing] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [sessionStartIndex, setSessionStartIndex] = useState(0);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const {
    scrollRef: messagesContainerRef,
    canScrollUp,
    canScrollDown,
    handleScroll: handleEdgeFadeScroll,
  } = useScrollEdgeFade<HTMLDivElement>();
  const lastUserMessageRef = useRef<HTMLDivElement>(null);
  const wasAbortedRef = useRef(false);

  const router = useRouter();
  const pathname = usePathname();
  const activePageContext = useActivePageContext();
  const { isAuthenticated, userRole, isInstructorOrAdmin, isSuperAdmin } = useAuth();

  const { data: myOrgs = [] } = useMyOrganizationsQuery({ enabled: isAuthenticated });
  const { data: pendingInvites = [] } = useMyInvitationsQuery(InvitationStatus.PENDING, {
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  const { data: teachingCourses = [] } = useInstructorCoursesQuery(20, {
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
  });

  const realOrgs = useMemo(
    () =>
      myOrgs.filter((org) => org.id !== "partner_community" && org.slug !== "partner_community"),
    [myOrgs],
  );

  const primaryOwnedOrg = useMemo(
    () =>
      realOrgs.find((org) => {
        const r = (org.roleInOrg || "").toUpperCase();
        return r.includes("OWNER") || r.includes("ADMIN");
      }) ?? realOrgs[0],
    [realOrgs],
  );

  const isOrgTA = useMemo(
    () => myOrgs.some((org) => (org.roleInOrg || "").toUpperCase() === "TA"),
    [myOrgs],
  );

  const canAccessStudio = isInstructorOrAdmin || isOrgTA || teachingCourses.length > 0;
  const canAccessOrg = isSuperAdmin || realOrgs.length > 0 || pendingInvites.length > 0;
  const canAccessAdmin = isSuperAdmin;
  const primaryOrgPath = primaryOwnedOrg?.slug
    ? `/org/${primaryOwnedOrg.slug}`
    : canAccessOrg
      ? "/org"
      : null;

  const handleSafeNavigate = useCallback(
    (path: string) => {
      const safePath = sanitizeRedirectPath(path, "");
      if (!safePath) return;
      router.push(safePath);
    },
    [router],
  );

  const handleMessagesScroll = useCallback(() => {
    handleEdgeFadeScroll();
  }, [handleEdgeFadeScroll]);

  const { agent } = useAgent({ agentId: "default" });
  const { copilotkit } = useCopilotKit();

  const agentMessages = agent?.messages;
  // Filter messages for current chat session
  const displayMessages = useMemo(() => {
    if (!agentMessages) return [];
    return agentMessages.slice(sessionStartIndex);
  }, [agentMessages, sessionStartIndex]);

  // Ephemeral thinking indicator: only shown while waiting before text or tool UI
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
          tail.role === "assistant" &&
          (getMessageText(tail.content).trim().length > 0 ||
            (Array.isArray((tail as AssistantMessage).toolCalls) &&
              ((tail as AssistantMessage).toolCalls?.length ?? 0) > 0));
        if (tail?.role === "user" || (tail?.role === "assistant" && !hasVisibleReply)) {
          setLastFailedPrompt(promptForRetry);
          setChatError("Trợ lý AI chưa thể phản hồi lúc này. Vui lòng thử lại.");
        }
      } catch (err) {
        if (wasAbortedRef.current) return;
        const msg = err instanceof Error ? err.message : "";
        const isAuthError = msg.includes("401") || msg.toLowerCase().includes("unauthorized");
        setLastFailedPrompt(promptForRetry);
        setChatError(
          isAuthError
            ? "Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang hoặc đăng nhập lại."
            : "Không thể kết nối với Trợ lý AI. Vui lòng thử lại.",
        );
      }
    },
    [agent, copilotkit],
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !agent || !copilotkit || agent.isRunning) return;

      agent.addMessage({
        id: crypto.randomUUID(),
        role: "user",
        content: trimmed,
      });
      setInputValue("");

      await runAgentSafely(trimmed);
    },
    [agent, copilotkit, runAgentSafely],
  );

  const handleStop = useCallback(() => {
    if (!agent?.isRunning) return;
    wasAbortedRef.current = true;
    agent.abortRun();
  }, [agent]);

  const handleRetry = useCallback(async () => {
    if (!lastFailedPrompt || !agent || agent.isRunning) return;
    const lastMsg = displayMessages[displayMessages.length - 1];
    const lastMsgMatches =
      lastMsg?.role === "user" && getMessageText(lastMsg.content).trim() === lastFailedPrompt;

    if (lastMsgMatches) {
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
    setSessionStartIndex(agent?.messages ? agent.messages.length : 0);
    setChatError(null);
    setLastFailedPrompt(null);
    setInputValue("");
  }, [agent]);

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

  const handleResizePointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizing(true);
    document.documentElement.setAttribute("data-ai-sidebar-resizing", "true");
    document.body.style.userSelect = "none";

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const nextWidth = clampSidebarWidth(window.innerWidth - moveEvent.clientX);
      setSidebarWidth(nextWidth);
      document.documentElement.style.setProperty("--ai-sidebar-width", `${nextWidth}px`);
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      const finalWidth = clampSidebarWidth(window.innerWidth - upEvent.clientX);
      setSidebarWidth(finalWidth);
      setIsResizing(false);
      document.documentElement.removeAttribute("data-ai-sidebar-resizing");
      document.body.style.userSelect = "";
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(finalWidth));
      } catch {
        // Ignore storage write errors
      }
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
  }, []);

  const handleResetSidebarWidth = useCallback(() => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH_PX);
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(DEFAULT_SIDEBAR_WIDTH_PX));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  // Push page content left on desktop when docked as right sidebar; always clean up on close/unmount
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

  // Close chatbot on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const lastUserMsgIndex = useMemo(() => {
    for (let i = displayMessages.length - 1; i >= 0; i--) {
      if (displayMessages[i].role === "user") return i;
    }
    return -1;
  }, [displayMessages]);

  const lastUserMsgId = lastUserMsgIndex >= 0 ? displayMessages[lastUserMsgIndex]?.id : undefined;

  // Scroll the newly submitted user message smoothly to the top of the chat viewport,
  // then keep the scroll position steady while the assistant streams long responses.
  useEffect(() => {
    if (!isOpen || !lastUserMsgId) return;
    const container = messagesContainerRef.current;
    const target = lastUserMessageRef.current;
    if (!container || !target) return;
    const frameId = requestAnimationFrame(() => {
      container.scrollTo({
        top: Math.max(0, target.offsetTop - 24),
        behavior: "smooth",
      });
    });
    return () => cancelAnimationFrame(frameId);
  }, [lastUserMsgId, isOpen, viewMode, messagesContainerRef]);

  // Push compact dynamic navigation, workspace access & active page context into Agent Context
  const platformContext = useMemo(
    () => ({
      currentPath: pathname,
      role: (userRole || "USER_ROLE_LEARNER").replace(/^USER_ROLE_/, ""),
      workspaces: {
        studio: canAccessStudio,
        org: canAccessOrg,
        admin: canAccessAdmin,
      },
      primaryOrgPath,
      activePage: activePageContext,
    }),
    [
      pathname,
      userRole,
      canAccessStudio,
      canAccessOrg,
      canAccessAdmin,
      primaryOrgPath,
      activePageContext,
    ],
  );

  useAgentContext({
    description:
      "Ngữ cảnh động gồm đường dẫn hiện tại, vai trò, quyền truy cập không gian làm việc và dữ liệu trang chi tiết đang mở (nếu có)",
    value: platformContext,
  });

  const validateNavigationPath = useCallback(
    (path: string): NavigationValidationResult => {
      const safePath = sanitizeRedirectPath(path, "");
      const pathOnly = safePath.split(/[?#]/)[0];
      const matchesPrefix = (prefix: string) =>
        pathOnly === prefix || pathOnly.startsWith(`${prefix}/`);

      if (
        !safePath ||
        matchesPrefix("/api") ||
        matchesPrefix("/auth") ||
        matchesPrefix("/rpc") ||
        matchesPrefix("/copilotkit") ||
        matchesPrefix("/assessments") ||
        matchesPrefix("/payment") ||
        matchesPrefix("/invitations")
      ) {
        return {
          allowed: false,
          reason: "Đường dẫn không hợp lệ hoặc không được phép điều hướng.",
        };
      }

      if (matchesPrefix("/admin") && !canAccessAdmin) {
        return {
          allowed: false,
          reason:
            "Bạn không có quyền truy cập Trung tâm Điều hành Hệ thống (chỉ dành cho Quản trị viên).",
        };
      }

      if (matchesPrefix("/studio") && !canAccessStudio) {
        return {
          allowed: false,
          reason:
            "Tài khoản chưa có quyền truy cập LMS Studio. Bạn có thể nộp đơn đăng ký Giảng viên tại /become-an-instructor.",
        };
      }

      if (matchesPrefix("/org") && !canAccessOrg) {
        return {
          allowed: false,
          reason: "Bạn chưa thuộc tổ chức B2B nào và chưa có lời mời tham gia tổ chức.",
        };
      }

      return { allowed: true, safePath };
    },
    [canAccessAdmin, canAccessStudio, canAccessOrg],
  );

  // Layer 1: Domain-agnostic Composable Micro-Hooks (askUser, screen reader/actions, navigation)
  useAskUserTool();
  useScreenTools();
  useNavigationTools({
    onNavigate: handleSafeNavigate,
    validateNavigationPath,
  });

  // Layer 2: LMS-specific Domain Tools (findCourses)
  useLmsDomainTools({
    onNavigate: handleSafeNavigate,
  });

  return (
    <div
      data-ai-ignore="true"
      className={
        isDockedOpen
          ? "fixed inset-y-0 right-0 z-widget flex pointer-events-auto max-w-full"
          : "fixed bottom-6 right-6 z-widget flex flex-col items-end pointer-events-auto"
      }
    >
      {/* Chat Panel (Floating Popup or Docked Right Sidebar — single tree preserves session) */}
      {isOpen && (
        <section
          aria-label="Trợ lý AI Hỗ Trợ"
          style={isDockedOpen ? { width: `min(100vw, ${sidebarWidth}px)` } : undefined}
          className={
            isDockedOpen
              ? "relative h-dvh w-full bg-surface-container-lowest border-l border-outline-variant/40 shadow-xl lg:shadow-none flex flex-col overflow-hidden overscroll-contain transition-colors duration-[200ms] ease-m3-emphasized"
              : "mb-3 w-90 sm:w-100 max-w-[calc(100vw-2rem)] h-130 max-h-[calc(100dvh-9rem)] bg-surface-container-lowest border border-outline-variant/30 rounded-3xl shadow-2xl flex flex-col overflow-hidden overscroll-contain transition-colors duration-[200ms] ease-m3-emphasized"
          }
        >
          {/* Left-edge Resize Handle (Desktop Docked Mode) */}
          {isDockedOpen && (
            <div
              onPointerDown={handleResizePointerDown}
              onDoubleClick={handleResetSidebarWidth}
              title="Kéo để thay đổi độ rộng (nhấp đúp để đặt lại)"
              className={`hidden sm:block absolute inset-y-0 left-0 w-1.5 z-10 cursor-col-resize transition-colors ${
                isResizing ? "bg-primary/50" : "hover:bg-primary/30"
              }`}
              aria-hidden="true"
            />
          )}

          {/* Header Bar (Frameless MD3 Surface Header with Scroll-Edge Fade) */}
          <div className="h-12 px-4 bg-surface-container-lowest flex items-center justify-between shrink-0 relative z-20">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              <h3 className="font-bold text-sm text-on-surface">Trợ lý AI</h3>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="text"
                iconOnly
                onClick={handleNewChat}
                className="size-7 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-full"
                title="Tạo cuộc trò chuyện mới"
                aria-label="Tạo cuộc trò chuyện mới"
              >
                <MessageSquarePlus className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="text"
                iconOnly
                onClick={handleToggleViewMode}
                className="size-7 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-full"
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
              </Button>
              <Button
                type="button"
                variant="text"
                iconOnly
                onClick={() => setIsOpen(false)}
                className="size-7 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded-full"
                title="Đóng Trợ lý AI"
                aria-label="Đóng Trợ lý AI"
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>

            {/* Top Floating Gradient Fade Overlay */}
            <div
              className={`absolute top-full inset-x-0 h-6 bg-gradient-to-b from-surface-container-lowest via-surface-container-lowest/80 to-transparent pointer-events-none z-20 transition-opacity duration-200 ${
                canScrollUp ? "opacity-100" : "opacity-0"
              }`}
              aria-hidden="true"
            />
          </div>

          {/* Messages Area with Dynamic Scroll Edge Fade */}
          <div
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            role="log"
            aria-live="polite"
            aria-label="Nội dung cuộc trò chuyện với Trợ lý AI"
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
                          <p className="whitespace-pre-wrap leading-relaxed">
                            {getMessageText(msg.content)}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const roleStr = msg.role as string;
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
                      className={`min-h-[calc(100%+16px)] flex flex-col gap-4 ${priorMessages.length > 0 ? "pt-6" : ""}`}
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
                              className="shrink-0 h-7 px-2.5 text-xs"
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
                <h3 className="text-base font-semibold text-on-surface mb-1">
                  Xin chào. Tôi có thể giúp gì?
                </h3>
                <p className="text-xs text-on-surface-variant max-w-xs leading-relaxed mb-6">
                  Hỏi tôi bất kỳ điều gì về các khóa học, chứng chỉ hoặc hướng dẫn sử dụng hệ thống.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 w-full max-w-md">
                  {WELCOME_SUGGESTIONS.map((prompt) => (
                    <Chip
                      key={prompt}
                      type="button"
                      variant="suggestion"
                      elevation="elevated"
                      onClick={() => sendMessage(prompt)}
                      className="max-w-full sm:text-xs px-3"
                    >
                      {prompt}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(inputValue);
            }}
            autoComplete="off"
            aria-label="Khung gửi tin nhắn cho Trợ lý AI"
            className="p-3 bg-surface-container-lowest flex flex-col gap-2 shrink-0 relative z-20"
          >
            {/* Bottom Floating Gradient Fade Overlay */}
            <div
              className={`absolute bottom-full inset-x-0 h-10 bg-gradient-to-t from-surface-container-lowest via-surface-container-lowest/80 to-transparent pointer-events-none z-20 transition-opacity duration-200 ${
                canScrollDown ? "opacity-100" : "opacity-0"
              }`}
              aria-hidden="true"
            />
            <div className="flex items-center gap-2 bg-surface-container-low border border-outline-variant/30 rounded-full pl-2 pr-1.5 py-1 focus-within:ring-2 focus-within:ring-primary/20 focus-within:border-primary transition-colors">
              <Input
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="Hỏi tôi bất cứ điều gì…"
                aria-label="Nhập câu hỏi cho Trợ lý AI"
                autoComplete="off"
                autoCorrect="off"
                data-form-type="other"
                data-1p-ignore
                data-lpignore="true"
                spellCheck={false}
                className="flex-1 bg-transparent border-none outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 shadow-none text-sm text-on-surface placeholder:text-on-surface-variant/70 py-1"
              />
              {agent?.isRunning ? (
                <AIStopButton onClick={handleStop} />
              ) : (
                <IconButton
                  type="submit"
                  variant="filled"
                  size="xs"
                  disabled={!inputValue.trim()}
                  className={`w-8 h-8 rounded-full shrink-0 ${
                    !inputValue.trim()
                      ? "bg-surface-container-high text-on-surface-variant/50 cursor-not-allowed"
                      : "bg-primary text-primary-foreground hover:bg-primary-hover shadow-xs cursor-pointer active:scale-[0.98] disabled:active:scale-100"
                  }`}
                  title="Gửi tin nhắn"
                  aria-label="Gửi tin nhắn"
                >
                  <ArrowUp className="size-4" aria-hidden="true" />
                </IconButton>
              )}
            </div>

            <p className="text-xs text-center text-on-surface-variant/70">
              AI có thể mắc sai sót. Vui lòng kiểm tra lại thông tin quan trọng.
            </p>
          </form>
        </section>
      )}

      {/* Floating Action Circular Button (hidden while docked open as right sidebar) */}
      {!isDockedOpen && (
        <div className="relative flex items-center">
          <Tooltip content="Trợ lý AI" side="left">
            <IconButton
              variant="filled"
              size="md"
              onClick={() => setIsOpen((prev) => !prev)}
              className="size-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:shadow-xl hover:scale-105 active:scale-[0.98] disabled:active:scale-100 transition-[background-color,box-shadow,transform,scale] duration-[200ms] ease-m3-emphasized relative border-none"
              aria-label="Trợ lý AI"
            >
              {isOpen ? (
                <X
                  className="size-6 transform transition-transform duration-[200ms] ease-m3-emphasized"
                  aria-hidden="true"
                />
              ) : (
                <>
                  {/* AI Chatbot Icon */}
                  <BotMessageSquare className="size-7" aria-hidden="true" />
                  {/* Active Online Status Indicator */}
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
