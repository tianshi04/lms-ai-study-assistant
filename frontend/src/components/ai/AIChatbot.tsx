"use client";

import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import {
  useFrontendTool,
  useAgentContext,
  useAgent,
  useCopilotKit,
} from "@copilotkit/react-core/v2";
import { useRouter, usePathname } from "next/navigation";
import { z } from "zod";
import {
  Sparkles,
  X,
  BotMessageSquare,
  MessageSquarePlus,
  ArrowUp,
  Square,
  AlertCircle,
  RotateCcw,
} from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tooltip } from "@/components/ui/Tooltip";
import { AssistantMessageItem } from "@/components/ai/AssistantMessageItem";
import {
  CourseSearchResultCards,
  isCourseSearchResultPayload,
  type CourseSearchCardItem,
  type CourseSearchResultPayload,
} from "@/components/ai/CourseSearchResultCards";
import { getMessageText } from "@/components/ai/utils";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, type Course } from "@/gen/catalog/v1/catalog_pb";
import { InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useInstructorCoursesQuery,
  useMyInvitationsQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";

import { Progress } from "@/components/ui/Progress";
import { CopilotProvider } from "@/components/providers/CopilotProvider";

const NEAR_BOTTOM_THRESHOLD_PX = 64;

function toCourseSearchCardItem(course: Course): CourseSearchCardItem {
  return {
    id: course.id,
    slug: course.slug,
    title: course.title,
    partnerName: course.partnerName,
    subject: course.subject,
    level: course.level,
    averageRating: course.averageRating,
    reviewCount: course.reviewCount,
    price: course.price,
  };
}

export function AIChatbot() {
  return (
    <CopilotProvider>
      <AIChatbotPanel />
    </CopilotProvider>
  );
}

function AIChatbotPanel() {
  const [isOpen, setIsOpen] = useState(false);
  const [inputValue, setInputValue] = useState("");
  const [sessionStartIndex, setSessionStartIndex] = useState(0);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const wasAbortedRef = useRef(false);

  const router = useRouter();
  const pathname = usePathname();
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
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
  }, []);

  const { agent } = useAgent({ agentId: "default" });
  const { copilotkit } = useCopilotKit();

  const agentMessages = agent?.messages;
  // Filter messages for current chat session
  const displayMessages = useMemo(() => {
    if (!agentMessages) return [];
    return agentMessages.slice(sessionStartIndex);
  }, [agentMessages, sessionStartIndex]);

  // Thinking indicator should ONLY show before AI emits its response text
  const showThinkingIndicator = useMemo(() => {
    if (!agent?.isRunning) return false;
    if (!displayMessages || displayMessages.length === 0) return true;
    const lastMsg = displayMessages[displayMessages.length - 1];
    if (lastMsg.role === "user") return true;
    const text = getMessageText(lastMsg.content).trim();
    if (!text) return true;
    return false;
  }, [agent?.isRunning, displayMessages]);

  const runAgentSafely = useCallback(
    async (promptForRetry: string) => {
      if (!agent || !copilotkit) return;
      wasAbortedRef.current = false;
      setChatError(null);
      setLastFailedPrompt(null);

      try {
        await copilotkit.runAgent({ agent });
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

      isNearBottomRef.current = true;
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
    isNearBottomRef.current = true;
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
    isNearBottomRef.current = true;
  }, [agent]);

  useEffect(() => {
    if (isOpen && isNearBottomRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [displayMessages, agent?.isRunning, isOpen]);

  // Push compact dynamic navigation & workspace access context into Agent Context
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
    }),
    [pathname, userRole, canAccessStudio, canAccessOrg, canAccessAdmin, primaryOrgPath],
  );

  useAgentContext({
    description:
      "Ngữ cảnh động gồm đường dẫn hiện tại, vai trò và quyền truy cập không gian làm việc của người dùng",
    value: platformContext,
  });

  // Tool 1: Navigation assistant
  useFrontendTool({
    name: "navigateTo",
    description:
      "Chuyển hướng người dùng đến một trang hợp lệ đúng quyền hạn trên hệ thống LMS (không tự đoán ID động [courseId]/[slug]/[certId]).",
    parameters: z.object({
      path: z
        .string()
        .describe(
          "Đường dẫn tương đối hợp lệ trong bản đồ trang (ví dụ: '/', '/courses', '/my-learning', '/my-learning?tab=certificates', '/billing?tab=orders', '/billing?tab=financial-aid', '/billing?tab=redeem', '/forum', '/notifications', '/settings', '/verify', '/partners', '/become-an-instructor', hoặc '/studio', '/org', '/admin' khi người dùng có quyền tương ứng)",
        ),
    }),
    handler: async ({ path }: { path: string }) => {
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
          success: false,
          message: "Đường dẫn không hợp lệ hoặc không được phép điều hướng.",
          path,
        };
      }

      if (matchesPrefix("/admin") && !canAccessAdmin) {
        return {
          success: false,
          message:
            "Bạn không có quyền truy cập Trung tâm Điều hành Hệ thống (chỉ dành cho Quản trị viên).",
          path: safePath,
        };
      }

      if (matchesPrefix("/studio") && !canAccessStudio) {
        return {
          success: false,
          message:
            "Tài khoản chưa có quyền truy cập LMS Studio. Bạn có thể nộp đơn đăng ký Giảng viên tại /become-an-instructor.",
          path: safePath,
        };
      }

      if (matchesPrefix("/org") && !canAccessOrg) {
        return {
          success: false,
          message: "Bạn chưa thuộc tổ chức B2B nào và chưa có lời mời tham gia tổ chức.",
          path: safePath,
        };
      }

      router.push(safePath);
      return {
        success: true,
        message: `Đã chuyển hướng thành công đến ${safePath}`,
        path: safePath,
      };
    },
  });

  // Tool 2: Search catalog courses (real RPC query + interactive Course Cards)
  useFrontendTool({
    name: "searchCourses",
    description:
      "Tìm kiếm khóa học thực tế trong danh mục theo từ khóa, kỹ năng hoặc tên khóa học và hiển thị thẻ khóa học gợi ý ngay trong khung chat.",
    parameters: z.object({
      keyword: z.string().describe("Từ khóa, tên khóa học hoặc kỹ năng muốn tìm"),
    }),
    handler: async ({ keyword }: { keyword: string }): Promise<CourseSearchResultPayload> => {
      const searchUrl = `/courses?q=${encodeURIComponent(keyword)}`;
      try {
        const client = getRpcClient(CatalogService);
        const res = await client.listCourses({
          searchQuery: keyword,
          pageSize: 5,
        });
        return {
          type: "course_search_results",
          label: `"${keyword}"`,
          searchUrl,
          courses: res.courses.slice(0, 5).map(toCourseSearchCardItem),
        };
      } catch {
        return {
          type: "course_search_results",
          label: `"${keyword}"`,
          searchUrl,
          courses: [],
        };
      }
    },
  });

  // Tool 3: Filter courses by category (real RPC query + interactive Course Cards)
  useFrontendTool({
    name: "filterCoursesByCategory",
    description:
      "Lọc danh mục khóa học thực tế theo chủ đề hoặc lĩnh vực (ví dụ: Khoa học Máy tính, Khoa học Dữ liệu, Trí tuệ Nhân tạo & Machine Learning, Kinh doanh & Kinh tế, Công nghệ Thông tin) và hiển thị thẻ khóa học gợi ý.",
    parameters: z.object({
      category: z.string().describe("Tên danh mục hoặc chủ đề khóa học"),
    }),
    handler: async ({ category }: { category: string }): Promise<CourseSearchResultPayload> => {
      const searchUrl = `/courses?category=${encodeURIComponent(category)}`;
      try {
        const client = getRpcClient(CatalogService);
        let res = await client.listCourses({
          subject: category,
          pageSize: 5,
        });
        if (res.courses.length === 0) {
          res = await client.listCourses({
            searchQuery: category,
            pageSize: 5,
          });
        }
        return {
          type: "course_search_results",
          label: `chủ đề "${category}"`,
          searchUrl,
          courses: res.courses.slice(0, 5).map(toCourseSearchCardItem),
        };
      } catch {
        return {
          type: "course_search_results",
          label: `chủ đề "${category}"`,
          searchUrl,
          courses: [],
        };
      }
    },
  });

  // Tool 4: View certificates
  useFrontendTool({
    name: "viewCertificates",
    description: "Chuyển nhanh đến trang xem và tải Chứng chỉ học tập cá nhân của học viên.",
    parameters: z.object({}),
    handler: async () => {
      router.push("/my-learning?tab=certificates");
      return {
        success: true,
        message: "Đã chuyển sang trang Chứng chỉ học tập cá nhân",
      };
    },
  });

  // Tool 5: Apply financial aid
  useFrontendTool({
    name: "applyFinancialAid",
    description: "Mở trang nộp đơn xin Hỗ trợ tài chính / Học bổng khóa học.",
    parameters: z.object({}),
    handler: async () => {
      router.push("/billing?tab=financial-aid");
      return {
        success: true,
        message: "Đã chuyển sang trang nộp đơn Hỗ trợ tài chính",
      };
    },
  });

  return (
    <div className="fixed bottom-6 right-6 z-widget flex flex-col items-end pointer-events-auto">
      {/* Floating Chat Box Window */}
      {isOpen && (
        <section
          aria-label="Trợ lý AI Hỗ Trợ"
          className="mb-3 w-[360px] sm:w-[400px] max-w-[calc(100vw-2rem)] h-[520px] max-h-[calc(100vh-9rem)] bg-surface-container-lowest border border-outline-variant/30 rounded-3xl shadow-2xl flex flex-col overflow-hidden transition-colors duration-m3-short-4 ease-m3-emphasized"
        >
          {/* Header Bar (MD3 Tonal Surface Header) */}
          <div className="px-4 py-3 bg-surface-container-lowest border-b border-outline-variant/20 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-primary">
                <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-sm text-on-surface tracking-wide">Trợ lý AI</h3>
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                type="button"
                variant="standard"
                size="xs"
                onClick={handleNewChat}
                className="w-8 h-8 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
                title="Tạo cuộc trò chuyện mới"
                aria-label="Tạo cuộc trò chuyện mới"
              >
                <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
              </IconButton>
              <IconButton
                type="button"
                variant="standard"
                size="xs"
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
                title="Đóng Trợ lý AI"
                aria-label="Đóng Trợ lý AI"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </IconButton>
            </div>
          </div>

          {/* Messages Area */}
          <div
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            role="log"
            aria-live="polite"
            aria-label="Nội dung cuộc trò chuyện với Trợ lý AI"
            className="flex-1 overflow-y-auto p-4 space-y-4 bg-surface-container-lowest"
          >
            {displayMessages && displayMessages.length > 0 ? (
              <>
                {displayMessages.map((msg, idx) => {
                  if (msg.role === "user") {
                    return (
                      <div key={msg.id} className="flex flex-col items-end w-full my-1">
                        <div className="text-xs px-3.5 py-2 max-w-[85%] rounded-2xl bg-primary-container text-on-primary-container rounded-tr-xs font-medium border border-primary/15 shadow-2xs">
                          <p className="whitespace-pre-wrap leading-relaxed">
                            {getMessageText(msg.content)}
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const rawText = getMessageText(msg.content).trim();
                  const roleStr = msg.role as string;

                  if (
                    roleStr === "tool" ||
                    roleStr === "action" ||
                    (rawText.startsWith("{") && rawText.endsWith("}"))
                  ) {
                    try {
                      const parsed: unknown = JSON.parse(rawText);
                      if (isCourseSearchResultPayload(parsed)) {
                        return (
                          <div key={msg.id} className="w-full flex flex-col my-1">
                            <CourseSearchResultCards
                              payload={parsed}
                              onNavigate={handleSafeNavigate}
                            />
                          </div>
                        );
                      }
                      return null;
                    } catch {
                      if (roleStr === "tool" || roleStr === "action") return null;
                    }
                  }

                  if (!rawText) return null;

                  const isLastAssistantMsg = idx === displayMessages.length - 1;
                  const isStreaming = Boolean(agent?.isRunning && isLastAssistantMsg);

                  return (
                    <div key={msg.id} className="w-full flex flex-col my-1">
                      <AssistantMessageItem text={rawText} isStreaming={isStreaming} />
                    </div>
                  );
                })}

                {showThinkingIndicator && (
                  <output
                    aria-live="polite"
                    className="flex items-center gap-2 text-xs text-on-surface-variant italic py-1 animate-pulse"
                  >
                    <Progress.Circular
                      size="sm"
                      className="w-3.5 h-3.5"
                      ariaLabel="Trợ lý AI đang suy nghĩ"
                    />
                    <span>Trợ lý AI đang suy nghĩ…</span>
                  </output>
                )}

                {chatError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-destructive/10 border border-destructive/25 p-2.5 flex items-start justify-between gap-2 text-xs text-destructive"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="leading-relaxed">{chatError}</span>
                    </div>
                    {lastFailedPrompt && (
                      <Button
                        type="button"
                        variant="tonal"
                        size="xs"
                        onClick={handleRetry}
                        leadingIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                        className="shrink-0 h-7 px-2.5 text-[11px]"
                      >
                        Thử lại
                      </Button>
                    )}
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            ) : (
              /* Empty Chat Welcome Screen (MD3 Centered Tonal Hero) */
              <div className="h-full flex flex-col items-center justify-center text-center p-6 my-auto">
                <div
                  className="w-14 h-14 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-3 shadow-2xs"
                  aria-hidden="true"
                >
                  <Sparkles aria-hidden="true" className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-on-surface mb-1.5">
                  Xin chào. Tôi có thể giúp gì cho bạn?
                </h3>
                <p className="text-xs text-on-surface-variant max-w-xs leading-relaxed">
                  Hỏi tôi bất kỳ điều gì về các khóa học, chứng chỉ hoặc hướng dẫn sử dụng hệ thống.
                </p>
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
            className="p-3 bg-surface-container-lowest border-t border-outline-variant/20 flex flex-col gap-2 shrink-0"
          >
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
                className="flex-1 bg-transparent border-none outline-none focus:outline-none focus-visible:outline-none focus-visible:ring-0 shadow-none text-xs text-on-surface placeholder:text-on-surface-variant/70 py-1"
              />
              {agent?.isRunning ? (
                <IconButton
                  type="button"
                  variant="filled"
                  size="xs"
                  onClick={handleStop}
                  className="w-8 h-8 rounded-full shrink-0 bg-destructive/15 text-destructive hover:bg-destructive/25 cursor-pointer active:scale-95"
                  title="Dừng phản hồi"
                  aria-label="Dừng phản hồi"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                </IconButton>
              ) : (
                <IconButton
                  type="submit"
                  variant="filled"
                  size="xs"
                  disabled={!inputValue.trim()}
                  className={`w-8 h-8 rounded-full shrink-0 ${
                    !inputValue.trim()
                      ? "bg-surface-container-high text-on-surface-variant/50 cursor-not-allowed"
                      : "bg-primary text-primary-foreground hover:bg-primary-hover shadow-xs cursor-pointer active:scale-95"
                  }`}
                  title="Gửi tin nhắn"
                  aria-label="Gửi tin nhắn"
                >
                  <ArrowUp className="w-4 h-4" aria-hidden="true" />
                </IconButton>
              )}
            </div>

            <p className="text-xs text-center text-on-surface-variant/70">
              AI có thể mắc sai sót. Vui lòng kiểm tra lại thông tin quan trọng.
            </p>
          </form>
        </section>
      )}

      {/* Floating Action Circular Button (MD3 Primary FAB) */}
      <div className="relative flex items-center">
        <Tooltip content="Trợ lý AI" side="left">
          <IconButton
            variant="filled"
            size="md"
            onClick={() => setIsOpen((prev) => !prev)}
            className="w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:shadow-xl hover:scale-105 active:scale-95 transition-colors duration-m3-short-4 ease-m3-emphasized relative border-none"
            aria-label="Trợ lý AI"
          >
            {isOpen ? (
              <X
                className="w-6 h-6 transform transition-transform duration-m3-short-4 ease-m3-emphasized"
                aria-hidden="true"
              />
            ) : (
              <>
                {/* AI Chatbot Icon */}
                <BotMessageSquare className="w-7 h-7" aria-hidden="true" />
                {/* Active Online Status Indicator */}
                <span className="absolute top-1 right-1 w-3.5 h-3.5 bg-success border-2 border-background rounded-full" />
              </>
            )}
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
}
