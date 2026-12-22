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
import { useRouter } from "next/navigation";
import {
  CopilotChatConfigurationProvider,
  CopilotKitCoreRuntimeConnectionStatus,
  CopilotChatToolCallsView,
  useAgent,
  useAgentContext,
  useCopilotKit,
  useRenderActivityMessage,
  type ActivityMessage,
  type AssistantMessage,
} from "@copilotkit/react-core/v2";
import { Sparkles, AlertCircle, RotateCcw, Maximize2 } from "lucide-react";
import type { LearningProgress, PersonalNote } from "@/gen/learning/v1/learning_pb";
import type { Course, LearningItem } from "@/gen/catalog/v1/catalog_pb";
import {
  PLAYBACK_CONTEXT_BUCKET_SECONDS,
  READING_CONTEXT_MAX_CHARS,
  buildCourseOutlineSummary,
  buildProgressSummary,
  buildReadingOutline,
  buildTranscriptContextWindow,
  formatTime,
  getItemTypeName,
  truncateAtBoundary,
} from "./utils";
import {
  createCourseMountProvider,
  getVirtualLessonPath,
  type VfsTranscriptCue,
} from "@/lib/ai/vfs/providers/course_provider";
import { createMeMountProvider } from "@/lib/ai/vfs/providers/me_provider";
import { createCatalogMountProvider } from "@/lib/ai/vfs/providers/catalog_provider";
import { createGuideMountProvider } from "@/lib/ai/vfs/providers/guide_provider";
import { VfsRouter } from "@/lib/ai/vfs/router";
import { useVfsTools } from "@/components/ai/tools/useVfsTools";
import { usePlaybackTime } from "@/lib/playback_time_store";
import { parseVTT } from "@/lib/vtt_parser";
import { getMessageText } from "@/components/ai/utils";
import { buildUserMessageContent, type ChatAttachment } from "@/lib/ai_attachments";
import {
  buildPageContextBlock,
  getCurrentFullUrl,
  prependPageContextBlock,
} from "@/lib/ai_activity_buffer";
import { AssistantMessageItem } from "@/components/ai/AssistantMessageItem";
import { AIChatComposer } from "@/components/ai/AIChatComposer";
import { AIChatHistoryPopover } from "@/components/ai/AIChatHistoryPopover";
import { UserMessageContent } from "@/components/ai/UserMessageContent";
import { AIThinkingIndicator, isAgentThinking } from "@/components/ai/AIChatStatusControls";
import { useAskUserTool } from "@/components/ai/tools/useAskUserTool";
import { useDynamicFollowUpSuggestions } from "@/components/ai/tools/useFollowUpSuggestionsTool";
import { useStudyTools } from "@/components/ai/tools/useStudyTools";
import { WORKSPACE_SYSTEM_PROMPTS } from "@/components/ai/workspace_prompts";
import { useNavigationTools } from "@/components/ai/tools/useNavigationTools";
import { useWorkspaceAccess } from "@/components/ai/tools/useWorkspaceAccess";
import {
  usePlayerDomainTools,
  type OpenLessonResult,
} from "@/components/player/ai/tools/usePlayerDomainTools";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Dialog } from "@/components/ui/Dialog";
import { Divider } from "@/components/ui/Divider";
import { useAIChatHistory } from "@/hooks/useAIChatHistory";
import { useQueuedSend } from "@/hooks/useQueuedSend";
import { useScrollEdgeFade } from "@/hooks/useScrollEdgeFade";

interface LessonSwitchDivider {
  beforeIndex: number;
  itemTitle: string;
}

export interface LearnPageAIChatbotRef {
  resetChat: () => void;
}

interface LearnPageAIChatbotProps {
  courseId: string;
  course?: Course | null;
  courseTitle: string;
  moduleTitle?: string;
  activeItem: LearningItem | null;
  progress?: LearningProgress | null;
  notes?: readonly PersonalNote[];
  isItemLockedById?: (itemId: string) => boolean;
  isPreviewMode?: boolean;
  isVideoItem?: boolean;
  transcriptText?: string;
  readingMarkdown?: string;
  externalPrompt?: string | null;
  onPromptConsumed?: () => void;
  onSeek: (seconds: number) => void;
  onOpenLesson: (target: string) => OpenLessonResult;
  onNoteCreated?: (note: PersonalNote) => void;
  onClose?: () => void;
}

export const LearnPageAIChatbot = forwardRef<LearnPageAIChatbotRef, LearnPageAIChatbotProps>(
  function LearnPageAIChatbot(props, ref) {
    return (
      <CopilotChatConfigurationProvider agentId="default">
        <LearnPageAIChatbotInner {...props} ref={ref} />
      </CopilotChatConfigurationProvider>
    );
  },
);

const LearnPageAIChatbotInner = forwardRef<LearnPageAIChatbotRef, LearnPageAIChatbotProps>(
  function LearnPageAIChatbotInner(
    {
      courseId,
      course,
      courseTitle,
      moduleTitle = "Bài học hiện tại",
      activeItem,
      progress,
      notes = [],
      isItemLockedById,
      isPreviewMode = false,
      isVideoItem,
      transcriptText = "",
      readingMarkdown = "",
      externalPrompt = null,
      onPromptConsumed,
      onSeek,
      onOpenLesson,
      onNoteCreated,
      onClose: _onClose,
    },
    ref,
  ) {
    const [inputValue, setInputValue] = useState("");
    const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
    const { followUpSuggestions, generateFollowUpSuggestions, clearFollowUpSuggestions } =
      useDynamicFollowUpSuggestions();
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
    const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null);
    const [hasSentInSession, setHasSentInSession] = useState(false);
    const scrollModeRef = useRef<"pin-user" | "bottom-instant">("pin-user");
    const [lessonDividers, setLessonDividers] = useState<LessonSwitchDivider[]>([]);
    const [trackedItemId, setTrackedItemId] = useState<string | undefined>(activeItem?.id);
    const lastUserMessageRef = useRef<HTMLDivElement>(null);
    const wasAbortedRef = useRef(false);
    const lastSentContextSigRef = useRef<string>("");
    const dynamicLearningContextRef = useRef<Record<string, unknown>>({});
    const [vttCache] = useState(() => new Map<string, VfsTranscriptCue[]>());

    const courseRef = useRef(course);
    const progressRef = useRef(progress);
    const notesRef = useRef<readonly PersonalNote[]>(notes);
    const isItemLockedByIdRef = useRef(isItemLockedById);
    const isPreviewModeRef = useRef(isPreviewMode);

    useEffect(() => {
      courseRef.current = course;
      progressRef.current = progress;
      notesRef.current = notes;
      isItemLockedByIdRef.current = isItemLockedById;
      isPreviewModeRef.current = isPreviewMode;
    }, [course, progress, notes, isItemLockedById, isPreviewMode]);

    useEffect(() => {
      vttCache.clear();
    }, [courseId, vttCache]);

    const [vfsRouter] = useState(
      () =>
        new VfsRouter([
          createCourseMountProvider({
            getCourse: () => courseRef.current,
            getProgress: () => progressRef.current,
            getNotes: () => notesRef.current,
            isItemLocked: (itemId) => isItemLockedByIdRef.current?.(itemId) ?? false,
            isPreviewMode: () => isPreviewModeRef.current,
            vttCache,
          }),
          createGuideMountProvider(),
          createMeMountProvider(),
          createCatalogMountProvider(),
        ]),
    );
    const {
      scrollRef: messagesContainerRef,
      canScrollUp,
      canScrollDown,
      handleScroll: handleEdgeFadeScroll,
    } = useScrollEdgeFade<HTMLDivElement>();

    const handleMessagesScroll = useCallback(() => {
      handleEdgeFadeScroll();
    }, [handleEdgeFadeScroll]);

    const { agent } = useAgent({ agentId: "default" });
    const { copilotkit } = useCopilotKit();
    const { renderActivityMessage } = useRenderActivityMessage();

    const agentMessages = agent?.messages;
    // Filter messages for current chat session
    const displayMessages = useMemo(() => {
      if (!agentMessages) return [];
      return agentMessages.slice(sessionStartIndex);
    }, [agentMessages, sessionStartIndex]);

    const expandedActivityMessage = useMemo<ActivityMessage | null>(() => {
      if (!expandedActivityId) return null;
      const found = displayMessages.find(
        (m) => m.id === expandedActivityId && (m.role as string) === "activity",
      );
      return found ? (found as ActivityMessage) : null;
    }, [displayMessages, expandedActivityId]);

    // Ephemeral thinking indicator: only shown while waiting before text or tool UI
    const showThinking = useMemo(
      () => isAgentThinking(displayMessages, Boolean(agent?.isRunning)),
      [agent?.isRunning, displayMessages],
    );

    const assessmentMode = useMemo<"graded" | "practice" | "none">(() => {
      if (activeItem?.type === 4 || activeItem?.type === 5 || activeItem?.type === 6) {
        return "graded";
      }
      if (activeItem?.type === 3) {
        return "practice";
      }
      return "none";
    }, [activeItem?.type]);

    const resolvedIsVideoItem =
      isVideoItem ?? (activeItem?.type === 1 || Boolean(activeItem?.videoUrl));

    // Dynamic Context-Aware Suggestion Pills based on active learning item type
    const suggestions = useMemo(() => {
      if (activeItem?.type === 1 || activeItem?.type === 2) {
        return [
          "Minh họa trực quan khái niệm này",
          "Cho tôi câu hỏi thực hành nhanh",
          "Tạo bộ thẻ ghi nhớ khái niệm chính",
          "Giải thích chủ đề này bằng các thuật ngữ đơn giản",
        ];
      }
      if (activeItem?.type === 3) {
        return [
          "Cho tôi câu hỏi luyện tập tương tự",
          "Tạo bộ thẻ ghi nhớ khái niệm liên quan",
          "Giải thích lại kiến thức nền tảng",
        ];
      }
      if (activeItem?.type === 4 || activeItem?.type === 5 || activeItem?.type === 6) {
        return [
          "Giải thích lại khái niệm nền tảng liên quan",
          "Giúp tôi kiểm tra tư duy từng bước",
          "Tạo bộ thẻ ôn tập công thức & nguyên lý",
        ];
      }
      return [
        "Giải thích chủ đề này bằng các thuật ngữ đơn giản",
        "Cho tôi một bản tóm tắt",
        "Cho tôi ví dụ thực tế",
      ];
    }, [activeItem?.type]);

    const clearLearnChatUiState = useCallback(() => {
      setSessionStartIndex(0);
      setLessonDividers([]);
      setChatError(null);
      setLastFailedPrompt(null);
      setInputValue("");
      setAttachments([]);
      setExpandedActivityId(null);
      lastSentContextSigRef.current = "";
      clearFollowUpSuggestions();
    }, [clearFollowUpSuggestions]);

    const handleLearnThreadHydrated = useCallback(() => {
      scrollModeRef.current = "bottom-instant";
      setHasSentInSession(false);
      clearLearnChatUiState();
    }, [clearLearnChatUiState]);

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
      agentId: "default",
      agent,
      onBeforeAbortRun: () => {
        wasAbortedRef.current = true;
      },
      onThreadHydrated: handleLearnThreadHydrated,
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
        clearLearnChatUiState();
      },
    });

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
            ((tail.role as string) === "activity" ||
              (tail.role === "assistant" &&
                (getMessageText(tail.content).trim().length > 0 ||
                  (Array.isArray((tail as AssistantMessage).toolCalls) &&
                    ((tail as AssistantMessage).toolCalls?.length ?? 0) > 0))));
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
          setLastFailedPrompt(promptForRetry);
          setChatError(
            isAuthError
              ? "Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang hoặc đăng nhập lại."
              : "Không thể kết nối với Trợ lý AI. Vui lòng thử lại.",
          );
        }
      },
      [agent, copilotkit, generateFollowUpSuggestions, persistCompletedTurn],
    );

    const sendNow = useCallback(
      async (text: string, files: ChatAttachment[] = []) => {
        const trimmed = text.trim();
        if ((!trimmed && files.length === 0) || !agent || !copilotkit || agent.isRunning) return;

        // Append dynamic learning context as `<page_context>` only when changed
        // to preserve 100% KV-Cache prefix on the static System Prompt.
        const currentUrl = getCurrentFullUrl() || `/learn/${courseId}`;
        const dynamicCtx = dynamicLearningContextRef.current;
        let ctxSig = "";
        try {
          ctxSig = `${currentUrl}|${JSON.stringify(dynamicCtx)}`;
        } catch {
          ctxSig = currentUrl;
        }

        let textForAgent = trimmed;
        if (ctxSig !== lastSentContextSigRef.current) {
          const block = buildPageContextBlock({
            currentUrl,
            pageData: dynamicCtx,
          });
          textForAgent = prependPageContextBlock(trimmed, block);
          lastSentContextSigRef.current = ctxSig;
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
      [agent, clearFollowUpSuggestions, copilotkit, courseId, markPendingTurn, runAgentSafely],
    );
    const sendMessage = useQueuedSend(
      copilotkit.runtimeConnectionStatus !== CopilotKitCoreRuntimeConnectionStatus.Connected &&
        copilotkit.runtimeConnectionStatus !== CopilotKitCoreRuntimeConnectionStatus.Error,
      sendNow,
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
      clearLearnChatUiState();
    }, [agent, clearLearnChatUiState, resetHistorySession]);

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

    const lastUserMsgIndex = useMemo(() => {
      for (let i = displayMessages.length - 1; i >= 0; i--) {
        if (displayMessages[i].role === "user") return i;
      }
      return -1;
    }, [displayMessages]);

    const lastUserMsgId = lastUserMsgIndex >= 0 ? displayMessages[lastUserMsgIndex]?.id : undefined;

    // Scroll newly submitted user message to top of chat viewport; jump instantly to bottom on history load.
    useEffect(() => {
      if (!lastUserMsgId) return;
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
    }, [lastUserMsgId, messagesContainerRef, handleEdgeFadeScroll]);

    const handleScrollToBottom = useCallback(() => {
      const container = messagesContainerRef.current;
      if (!container) return;
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }, [messagesContainerRef]);

    const effectiveFollowUpSuggestions =
      followUpSuggestions.length > 0 ? followUpSuggestions : restoredSuggestions;

    // Handle external AI prompt trigger (from VideoPlayer Prompt Chips or external actions)
    useEffect(() => {
      if (externalPrompt && externalPrompt.trim() && !agent?.isRunning) {
        void sendMessage(externalPrompt.trim());
        onPromptConsumed?.();
      }
    }, [agent?.isRunning, externalPrompt, onPromptConsumed, sendMessage]);

    // Resolve default multilingual VTT subtitle track (PR #171) so AI tutor reads new video subtitles too
    const defaultSubtitleUrl = useMemo(() => {
      if (!activeItem || activeItem.type !== 1) return "";
      const tracks = activeItem.subtitleTracks ?? [];
      const picked =
        tracks.find((t) => t.isDefault && Boolean(t.vttUrl)) ??
        tracks.find((t) => t.isVisible && Boolean(t.vttUrl));
      return picked?.vttUrl ?? "";
    }, [activeItem]);

    const [vttTranscriptState, setVttTranscriptState] = useState<{
      url: string;
      cues: { timestampSeconds: number; text: string }[];
    }>({ url: "", cues: [] });

    useEffect(() => {
      if (!defaultSubtitleUrl) return;
      const controller = new AbortController();
      fetch(defaultSubtitleUrl, { signal: controller.signal })
        .then((res) => {
          if (!res.ok) throw new Error("Failed to fetch VTT subtitle track");
          return res.text();
        })
        .then((raw) => {
          const parsed = parseVTT(raw).map((cue) => ({
            timestampSeconds: cue.startTime,
            text: cue.text,
          }));
          if (activeItem?.id && parsed.length > 0) {
            vttCache.set(activeItem.id, parsed);
          }
          setVttTranscriptState({ url: defaultSubtitleUrl, cues: parsed });
        })
        .catch(() => {
          // Ignore aborts/fetch errors and fall back to interactiveTranscripts / transcriptText
        });
      return () => controller.abort();
    }, [activeItem?.id, defaultSubtitleUrl, vttCache]);

    // Build transcript context: full transcript if within limit, otherwise sliding window around playback time
    const activeTranscriptSegment = useMemo(() => {
      const vttCues =
        defaultSubtitleUrl && vttTranscriptState.url === defaultSubtitleUrl
          ? vttTranscriptState.cues
          : undefined;
      const effectiveCues =
        vttCues && vttCues.length > 0 ? vttCues : activeItem?.interactiveTranscripts;
      return buildTranscriptContextWindow(effectiveCues, transcriptText, currentTimeBucket);
    }, [
      defaultSubtitleUrl,
      vttTranscriptState,
      activeItem?.interactiveTranscripts,
      transcriptText,
      currentTimeBucket,
    ]);

    const activeReadingRaw = readingMarkdown || activeItem?.readingMarkdown || "";
    const activeReadingContent = useMemo(
      () => truncateAtBoundary(activeReadingRaw, READING_CONTEXT_MAX_CHARS),
      [activeReadingRaw],
    );
    const activeReadingOutline = useMemo(
      () => buildReadingOutline(activeReadingRaw),
      [activeReadingRaw],
    );
    const activeVirtualPath = useMemo(
      () => (activeItem ? getVirtualLessonPath(activeItem) : null),
      [activeItem],
    );

    const courseOutline = useMemo(
      () => buildCourseOutlineSummary(course, isItemLockedById),
      [course, isItemLockedById],
    );
    const progressSummary = useMemo(
      () => buildProgressSummary(course, progress),
      [course, progress],
    );

    const staticCourseContext = useMemo(
      () => ({
        courseTitle,
        mountedVirtualRoots: vfsRouter.getMountedRootsSummary(),
        ...(courseOutline ? { courseOutline } : {}),
      }),
      [courseTitle, courseOutline, vfsRouter],
    );

    const dynamicLearningContext = useMemo(
      () => ({
        moduleTitle,
        assessmentMode,
        isGradedAssessment: assessmentMode === "graded",
        activeItem: activeItem
          ? {
              id: activeItem.id,
              title: activeItem.title,
              type: getItemTypeName(activeItem.type),
              estimatedMinutes: activeItem.estimatedMinutes,
              ...(activeVirtualPath ? { virtualPath: activeVirtualPath } : {}),
            }
          : null,
        ...(progressSummary ? { progress: progressSummary } : {}),
        ...(resolvedIsVideoItem
          ? {
              currentTimeSeconds: currentTimeBucket,
              currentTimeFormatted: formatTime(currentTimeBucket),
            }
          : {}),
        ...(activeTranscriptSegment ? { transcriptSnippet: activeTranscriptSegment } : {}),
        ...(activeReadingOutline ? { readingOutline: activeReadingOutline } : {}),
        ...(activeReadingContent ? { readingSnippet: activeReadingContent } : {}),
      }),
      [
        moduleTitle,
        assessmentMode,
        activeItem,
        activeVirtualPath,
        progressSummary,
        resolvedIsVideoItem,
        currentTimeBucket,
        activeTranscriptSegment,
        activeReadingOutline,
        activeReadingContent,
      ],
    );

    useEffect(() => {
      dynamicLearningContextRef.current = dynamicLearningContext;
    }, [dynamicLearningContext]);

    useAgentContext({
      description:
        "Hướng dẫn nghiệp vụ và giao thức sư phạm tổng quát 5 pha cho không gian trình phát bài học (Workspace System Prompt)",
      value: WORKSPACE_SYSTEM_PROMPTS.learn,
    });

    useAgentContext({
      description:
        "Ngữ cảnh tĩnh của khóa học (tên khóa học và đề cương các tuần/bài học — ổn định suốt phiên để tối ưu KV-Cache)",
      value: staticCourseContext,
    });

    // Layer 1: General HITL Micro-Hook
    useAskUserTool({ agentId: "default" });

    // Layer 2: Learn Workspace-Scoped Tools (Study Widgets + Player Controls)
    useStudyTools({
      agentId: "default",
      allowQuiz: assessmentMode !== "graded",
      lessonTitle: activeItem?.title,
      onFollowUp: sendMessage,
    });

    usePlayerDomainTools({
      agentId: "default",
      courseId,
      activeItemId: activeItem?.id,
      isVideoItem: resolvedIsVideoItem,
      onSeek,
      onOpenLesson,
      onNoteCreated,
    });

    const router = useRouter();
    const { validateNavigationPath } = useWorkspaceAccess();
    useNavigationTools({
      agentId: "default",
      onNavigate: (path) => router.push(path),
      validateNavigationPath,
    });

    useVfsTools({
      agentId: "default",
      router: vfsRouter,
    });

    return (
      <section
        aria-label="Trợ lý AI Học Tập"
        className="flex flex-col size-full bg-card text-foreground rounded-2xl overflow-hidden relative"
      >
        {/* Drawer Header (right padding reserves space for floating LearnSidebarHeader controls) */}
        <div className="h-12 pl-4 pr-24 lg:pr-32 bg-card flex items-center justify-between shrink-0 relative z-20">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            <span className="font-bold text-sm text-foreground">Trợ lý AI</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <AIChatHistoryPopover
              agentId="default"
              activeThreadId={activeThreadId}
              isLoadingThread={isLoadingThread}
              onSelectThread={(thread) => void selectThread(thread)}
              onDeletedThread={handleDeletedThread}
            />
          </div>

          {/* Top Floating Gradient Fade Overlay */}
          <div
            className={`absolute top-full inset-x-0 h-6 bg-gradient-to-b from-card via-card/80 to-transparent pointer-events-none z-20 transition-opacity duration-200 ${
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
          className="relative flex-1 overflow-y-auto p-4 space-y-4 bg-card scrollbar-none"
        >
          {displayMessages && displayMessages.length > 0 ? (
            (() => {
              const renderMessageNode = (msg: (typeof displayMessages)[number], idx: number) => {
                const switchedLessonTitle = dividerByIndex.get(idx);
                const dividerNode = switchedLessonTitle ? (
                  <div className="my-2 flex flex-col items-center gap-1">
                    <Divider variant="middle-inset" />
                    <span className="text-xs font-medium text-muted-foreground px-2.5 py-0.5 rounded-full bg-muted border border-border/30 max-w-full truncate">
                      Đã chuyển sang bài: {switchedLessonTitle}
                    </span>
                  </div>
                ) : null;

                if (msg.role === "user") {
                  return (
                    <div
                      key={msg.id}
                      ref={idx === lastUserMsgIndex ? lastUserMessageRef : undefined}
                      className="w-full flex flex-col"
                    >
                      {dividerNode}
                      <div className="flex flex-col items-end w-full my-1">
                        <div className="text-sm px-3.5 py-2 max-w-[85%] rounded-2xl bg-primary-soft text-primary-soft-foreground rounded-tr-xs font-medium border border-primary/15 shadow-2xs">
                          <UserMessageContent content={msg.content} />
                        </div>
                      </div>
                    </div>
                  );
                }

                if ((msg.role as string) === "activity") {
                  const isExpanded = expandedActivityId === msg.id;
                  const renderedActivity = isExpanded
                    ? null
                    : renderActivityMessage(msg as ActivityMessage);
                  if (!isExpanded && !renderedActivity && !dividerNode) return null;
                  return (
                    <div key={msg.id} className="w-full flex flex-col gap-1.5 my-1">
                      {dividerNode}
                      {(isExpanded || renderedActivity) && (
                        <div className="w-full rounded-2xl overflow-hidden border border-border/35 bg-card">
                          <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border/25 bg-muted/60">
                            <span className="text-xs font-medium text-muted-foreground truncate">
                              Minh họa tương tác
                            </span>
                            <Button
                              type="button"
                              variant="text"
                              size="sm"
                              onClick={() => setExpandedActivityId(msg.id)}
                              className="h-6 px-2 text-xs gap-1 text-muted-foreground hover:text-primary rounded-full shrink-0"
                              title="Phóng to toàn khung"
                              aria-label="Phóng to minh họa tương tác"
                            >
                              <Maximize2 className="size-3.5" aria-hidden="true" />
                              <span>Phóng to</span>
                            </Button>
                          </div>
                          {isExpanded ? (
                            <p className="px-3 py-4 text-xs text-center text-muted-foreground">
                              Đang mở ở chế độ phóng to…
                            </p>
                          ) : (
                            renderedActivity
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                if ((msg.role as string) !== "assistant") {
                  return dividerNode ? (
                    <div key={msg.id} className="w-full flex flex-col">
                      {dividerNode}
                    </div>
                  ) : null;
                }

                const assistantMsg = msg as AssistantMessage;
                const rawText = getMessageText(assistantMsg.content).trim();
                const hasToolCalls =
                  Array.isArray(assistantMsg.toolCalls) && assistantMsg.toolCalls.length > 0;

                if (!rawText && !hasToolCalls) {
                  return dividerNode ? (
                    <div key={assistantMsg.id} className="w-full flex flex-col">
                      {dividerNode}
                    </div>
                  ) : null;
                }

                const isLastAssistantMsg = idx === displayMessages.length - 1;
                const isStreaming = Boolean(agent?.isRunning && isLastAssistantMsg);

                return (
                  <div key={assistantMsg.id} className="w-full flex flex-col gap-1.5 my-1">
                    {dividerNode}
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
                    className={`${hasSentInSession ? "min-h-[calc(100%+16px)] " : ""}flex flex-col gap-4 ${priorMessages.length > 0 ? "pt-6" : ""}`}
                  >
                    {latestTurnMessages.map((msg, offset) =>
                      renderMessageNode(msg, splitIdx + offset),
                    )}
                    {dividerByIndex.has(displayMessages.length) && (
                      <div className="my-2 flex flex-col items-center gap-1">
                        <Divider variant="middle-inset" />
                        <span className="text-xs font-medium text-muted-foreground px-2.5 py-0.5 rounded-full bg-muted border border-border/30 max-w-full truncate">
                          Đã chuyển sang bài: {dividerByIndex.get(displayMessages.length)}
                        </span>
                      </div>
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
              <h3 className="text-base font-semibold text-foreground mb-1">
                Xin chào. Tôi có thể giúp gì?
              </h3>
              <p className="text-xs text-muted-foreground mb-6 max-w-xs">
                Hỏi bất cứ điều gì về bài học hoặc chọn một gợi ý bên dưới để bắt đầu.
              </p>

              {suggestions.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 w-full max-w-md">
                  {suggestions.map((text) => (
                    <Chip
                      key={text}
                      variant="suggestion"
                      elevation="elevated"
                      onClick={() => sendMessage(text)}
                      className="max-w-full sm:text-xs px-3"
                    >
                      {text}
                    </Chip>
                  ))}
                </div>
              )}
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
          placeholder="Hỏi về bài học, dán ảnh bài tập hoặc nói…"
          ariaLabel="Nhập câu hỏi cho Trợ lý AI Học Tập"
          canScrollDown={canScrollDown}
          onScrollToBottom={handleScrollToBottom}
          followUpSuggestions={effectiveFollowUpSuggestions}
          onSelectSuggestion={(prompt) => void sendMessage(prompt)}
        />

        <Dialog
          open={Boolean(expandedActivityMessage)}
          onOpenChange={(open) => {
            if (!open) setExpandedActivityId(null);
          }}
        >
          <Dialog.Content
            size="2xl"
            className="p-0 overflow-hidden max-h-[85dvh] flex flex-col bg-card"
          >
            <Dialog.Header className="px-6 py-4 pr-14 border-b border-border/40 bg-muted/60">
              <Dialog.Title className="text-base font-semibold text-foreground">
                Minh họa tương tác
              </Dialog.Title>
            </Dialog.Header>
            <div className="flex-1 min-h-[60vh] overflow-y-auto p-4 bg-card">
              {expandedActivityMessage && renderActivityMessage(expandedActivityMessage)}
            </div>
          </Dialog.Content>
        </Dialog>
      </section>
    );
  },
);
