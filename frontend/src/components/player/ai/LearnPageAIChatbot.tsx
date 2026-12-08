"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  forwardRef,
  useImperativeHandle,
} from "react";
import {
  useFrontendTool,
  useAgentContext,
  useAgent,
  useCopilotKit,
} from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Sparkles, ArrowUp, Square, AlertCircle, RotateCcw } from "lucide-react";
import type { PersonalNote } from "@/gen/learning/v1/learning_pb";
import type { LearningItem } from "@/gen/catalog/v1/catalog_pb";
import {
  PLAYBACK_CONTEXT_BUCKET_SECONDS,
  READING_CONTEXT_MAX_CHARS,
  buildTranscriptContextWindow,
  formatTime,
  getItemTypeName,
  truncateAtBoundary,
} from "./utils";
import { usePlaybackTime } from "@/lib/playback_time_store";
import { getMessageText } from "@/components/ai/utils";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Divider } from "@/components/ui/Divider";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { SaveNoteCard, TimestampSeekCard } from "./AIChatToolCards";
import { renderMessageItem } from "./AIChatMessageItem";
import { useScrollEdgeFade } from "@/hooks/useScrollEdgeFade";
import { Progress } from "@/components/ui/Progress";

const NEAR_BOTTOM_THRESHOLD_PX = 64;

interface LessonSwitchDivider {
  beforeIndex: number;
  itemTitle: string;
}

export interface LearnPageAIChatbotRef {
  resetChat: () => void;
}

interface LearnPageAIChatbotProps {
  courseId: string;
  courseTitle: string;
  moduleTitle?: string;
  activeItem: LearningItem | null;
  transcriptText?: string;
  readingMarkdown?: string;
  externalPrompt?: string | null;
  onPromptConsumed?: () => void;
  onSeek: (seconds: number) => void;
  onNextLesson?: () => void;
  onNoteCreated?: (note: PersonalNote) => void;
  onClose?: () => void;
}

export const LearnPageAIChatbot = forwardRef<LearnPageAIChatbotRef, LearnPageAIChatbotProps>(
  function LearnPageAIChatbot(
    {
      courseId,
      courseTitle,
      moduleTitle = "Bài học hiện tại",
      activeItem,
      transcriptText = "",
      readingMarkdown = "",
      externalPrompt = null,
      onPromptConsumed,
      onSeek,
      onNextLesson,
      onNoteCreated,
      onClose: _onClose,
    },
    ref,
  ) {
    const [inputValue, setInputValue] = useState("");
    // Bucketed playback time (15s steps) avoids re-rendering the chat tree every second
    // while keeping the sliding-window transcript aligned with the learner's position.
    const currentTimeBucket = usePlaybackTime(
      (t) =>
        Math.floor(Math.max(0, t) / PLAYBACK_CONTEXT_BUCKET_SECONDS) *
        PLAYBACK_CONTEXT_BUCKET_SECONDS,
    );
    const [sessionStartIndex, setSessionStartIndex] = useState(0);
    const [chatError, setChatError] = useState<string | null>(null);
    const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
    const [lessonDividers, setLessonDividers] = useState<LessonSwitchDivider[]>([]);
    const [trackedItemId, setTrackedItemId] = useState<string | undefined>(activeItem?.id);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const isNearBottomRef = useRef(true);
    const wasAbortedRef = useRef(false);
    const {
      scrollRef: messagesContainerRef,
      canScrollUp,
      canScrollDown,
      handleScroll: handleEdgeFadeScroll,
    } = useScrollEdgeFade<HTMLDivElement>();

    const handleMessagesScroll = useCallback(() => {
      handleEdgeFadeScroll();
      const el = messagesContainerRef.current;
      if (!el) return;
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      isNearBottomRef.current = distanceFromBottom <= NEAR_BOTTOM_THRESHOLD_PX;
    }, [handleEdgeFadeScroll, messagesContainerRef]);

    const { agent } = useAgent({ agentId: "learnAgent" });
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

    // Dynamic Context-Aware Suggestion Pills based on active learning item type
    const suggestions = useMemo(() => {
      if (activeItem?.type === 1 || activeItem?.type === 2) {
        return [
          "Giải thích chủ đề này bằng các thuật ngữ đơn giản",
          "Cho tôi một bản tóm tắt",
          "Cho tôi câu hỏi thực hành",
          "Cho tôi ví dụ thực tế",
        ];
      }
      if (
        activeItem?.type === 3 ||
        activeItem?.type === 4 ||
        activeItem?.type === 5 ||
        activeItem?.type === 6
      ) {
        return [
          "Gợi ý hướng giải bài tập này",
          "Giải thích khái niệm liên quan đến câu hỏi",
          "Cho tôi bài tập tương tự để luyện tập",
        ];
      }
      return [
        "Giải thích chủ đề này bằng các thuật ngữ đơn giản",
        "Cho tôi một bản tóm tắt",
        "Cho tôi ví dụ thực tế",
      ];
    }, [activeItem?.type]);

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
      setLessonDividers([]);
      setChatError(null);
      setLastFailedPrompt(null);
      setInputValue("");
      isNearBottomRef.current = true;
    }, [agent]);

    useImperativeHandle(
      ref,
      () => ({
        resetChat: handleNewChat,
      }),
      [handleNewChat],
    );

    // Record a visual divider when the learner switches to a different learning item mid-chat
    const displayMessagesLength = displayMessages.length;
    if (activeItem?.id !== trackedItemId) {
      const hadPreviousItem = Boolean(trackedItemId);
      setTrackedItemId(activeItem?.id);
      if (hadPreviousItem && activeItem?.id && displayMessagesLength > 0) {
        const nextTitle = activeItem.title || "Bài học mới";
        setLessonDividers((prev) => {
          if (prev.length > 0 && prev[prev.length - 1].beforeIndex === displayMessagesLength) {
            return [
              ...prev.slice(0, -1),
              { beforeIndex: displayMessagesLength, itemTitle: nextTitle },
            ];
          }
          return [...prev, { beforeIndex: displayMessagesLength, itemTitle: nextTitle }];
        });
      }
    }

    const dividerByIndex = useMemo(() => {
      const map = new Map<number, string>();
      for (const divider of lessonDividers) {
        map.set(divider.beforeIndex, divider.itemTitle);
      }
      return map;
    }, [lessonDividers]);

    useEffect(() => {
      if (isNearBottomRef.current) {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }
    }, [displayMessages, agent?.isRunning, lessonDividers]);

    // Handle external AI prompt trigger (from VideoPlayer Prompt Chips or external actions)
    useEffect(() => {
      if (externalPrompt && externalPrompt.trim()) {
        sendMessage(externalPrompt.trim());
        onPromptConsumed?.();
      }
    }, [externalPrompt, onPromptConsumed, sendMessage]);

    // Build transcript context: full transcript if within limit, otherwise sliding window around playback time
    const activeTranscriptSegment = useMemo(() => {
      return buildTranscriptContextWindow(
        activeItem?.interactiveTranscripts,
        transcriptText,
        currentTimeBucket,
      );
    }, [activeItem?.interactiveTranscripts, transcriptText, currentTimeBucket]);

    const activeReadingContent = useMemo(() => {
      const raw = readingMarkdown || activeItem?.readingMarkdown || "";
      return truncateAtBoundary(raw, READING_CONTEXT_MAX_CHARS);
    }, [readingMarkdown, activeItem?.readingMarkdown]);

    const learningContext = useMemo(
      () => ({
        courseTitle,
        moduleTitle,
        activeItem: activeItem
          ? {
              id: activeItem.id,
              title: activeItem.title,
              type: getItemTypeName(activeItem.type),
              estimatedMinutes: activeItem.estimatedMinutes,
            }
          : null,
        currentTimeSeconds: currentTimeBucket,
        currentTimeFormatted: formatTime(currentTimeBucket),
        transcriptSnippet: activeTranscriptSegment,
        readingSnippet: activeReadingContent,
      }),
      [
        courseTitle,
        moduleTitle,
        activeItem,
        currentTimeBucket,
        activeTranscriptSegment,
        activeReadingContent,
      ],
    );

    useAgentContext({
      description:
        "Ngữ cảnh bài học 4 tầng (Khóa học, Module, Bài học hiện tại, Mốc thời gian Video & Nội dung Bài đọc)",
      value: learningContext,
    });

    // Register CopilotKit Frontend Tools
    useFrontendTool({
      name: "recommendVideoTimestamp",
      description: "Đề xuất học viên tua đến mốc thời gian quan trọng trong Video",
      parameters: z.object({
        timestampSeconds: z.number().describe("Mốc thời gian tính bằng giây"),
        timestampLabel: z.string().optional().describe("Nhãn hiển thị mốc thời gian dạng MM:SS"),
        reason: z.string().optional().describe("Lý do đề xuất xem đoạn video này"),
      }),
      handler: async ({ timestampSeconds, timestampLabel, reason }) => {
        return { timestampSeconds, timestampLabel, reason };
      },
      render: ({ args, result }) => {
        const res = result as
          | { timestampSeconds?: number; timestampLabel?: string; reason?: string }
          | undefined;
        const seconds = args?.timestampSeconds ?? res?.timestampSeconds;
        const label = args?.timestampLabel ?? res?.timestampLabel;
        const reason = args?.reason ?? res?.reason;

        if (seconds === undefined) return null;

        return (
          <TimestampSeekCard seconds={seconds} label={label} reason={reason} onSeek={onSeek} />
        );
      },
    });

    useFrontendTool({
      name: "recommendSaveToNotes",
      description: "Đề xuất lưu một đoạn kiến thức vào Ghi chú cá nhân dưới dạng Card nút bấm",
      parameters: z.object({
        highlightedContent: z.string().describe("Nội dung kiến thức đề xuất lưu vào ghi chú"),
        commentText: z.string().optional().describe("Ghi chú bổ sung hoặc lý do đề xuất"),
      }),
      handler: async ({ highlightedContent, commentText }) => {
        return {
          highlightedContent,
          commentText: commentText || "Lưu từ Trợ lý AI Socratic",
        };
      },
      render: ({ args, result }) => {
        const res = result as { highlightedContent?: string; commentText?: string } | undefined;
        const content = args?.highlightedContent ?? res?.highlightedContent;
        const comment = args?.commentText ?? res?.commentText ?? "Lưu từ Trợ lý AI Socratic";

        if (!content) return null;

        return (
          <SaveNoteCard
            courseId={courseId}
            itemId={activeItem?.id}
            content={content}
            comment={comment}
            onNoteCreated={onNoteCreated}
          />
        );
      },
    });

    useFrontendTool({
      name: "navigateToNextLesson",
      description: "Chuyển sang bài học tiếp theo trong lộ trình khi học viên yêu cầu",
      parameters: z.object({}),
      handler: async () => {
        if (onNextLesson) {
          onNextLesson();
          return { success: true, message: "Đã chuyển sang bài học tiếp theo" };
        }
        return { success: false, message: "Không thể tự động chuyển bài học ở giao diện hiện tại" };
      },
    });

    return (
      <section
        aria-label="Trợ lý AI Học Tập"
        className="flex flex-col h-full w-full bg-surface-container-lowest text-on-surface rounded-3xl overflow-hidden relative"
      >
        {/* Drawer Header */}
        <div className="h-12 px-4 bg-surface-container-lowest flex items-center justify-between shrink-0 relative z-20">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" aria-hidden="true" />
            <span className="font-bold text-xs text-on-surface uppercase tracking-wider">
              Trợ lý AI
            </span>
          </div>

          {/* Top Floating Gradient Fade Overlay */}
          <div
            className={`absolute top-full inset-x-0 h-8 bg-gradient-to-b from-surface-container-lowest via-surface-container-lowest/80 to-transparent pointer-events-none z-20 transition-opacity duration-200 ${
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
          className="flex-1 overflow-y-auto p-4 space-y-4 bg-surface-container-lowest scrollbar-none"
        >
          {displayMessages && displayMessages.length > 0 ? (
            <>
              {displayMessages.map((msg, idx) => {
                const switchedLessonTitle = dividerByIndex.get(idx);
                return (
                  <div key={msg.id} className="w-full flex flex-col">
                    {switchedLessonTitle && (
                      <div className="my-2 flex flex-col items-center gap-1">
                        <Divider variant="middle-inset" />
                        <span className="text-[11px] font-medium text-on-surface-variant px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant/30 max-w-full truncate">
                          Đã chuyển sang bài: {switchedLessonTitle}
                        </span>
                      </div>
                    )}
                    {renderMessageItem(msg, courseId, activeItem?.id, onNoteCreated, onSeek)}
                  </div>
                );
              })}

              {dividerByIndex.has(displayMessages.length) && (
                <div className="my-2 flex flex-col items-center gap-1">
                  <Divider variant="middle-inset" />
                  <span className="text-[11px] font-medium text-on-surface-variant px-2.5 py-0.5 rounded-full bg-surface-container-low border border-outline-variant/30 max-w-full truncate">
                    Đã chuyển sang bài: {dividerByIndex.get(displayMessages.length)}
                  </span>
                </div>
              )}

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
            /* Empty Chat Welcome Screen & Centered Suggestion Chips */
            <div className="h-full flex flex-col items-center justify-center text-center p-6 my-auto">
              <div
                className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-3"
                aria-hidden="true"
              >
                <Sparkles aria-hidden="true" className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-on-surface mb-1">
                Xin chào. Tôi có thể giúp gì?
              </h3>
              <p className="text-xs text-on-surface-variant mb-6 max-w-xs">
                Hỏi bất cứ điều gì về bài học hoặc chọn một gợi ý bên dưới để bắt đầu.
              </p>

              {suggestions.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 max-w-md">
                  {suggestions.map((text) => (
                    <Chip
                      key={text}
                      variant="suggestion"
                      elevation="elevated"
                      onClick={() => sendMessage(text)}
                    >
                      {text}
                    </Chip>
                  ))}
                </div>
              )}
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
    );
  },
);
