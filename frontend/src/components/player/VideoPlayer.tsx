"use client";

import { RefObject, useState, useMemo } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useScrollEdgeFade } from "@/hooks/useScrollEdgeFade";
import type { LearningItem, InVideoQuiz } from "@/gen/catalog/v1/catalog_pb";
import { ItemType } from "@/gen/catalog/v1/catalog_pb";
import { ReadingLessonView } from "@/components/player/ReadingLessonView";

const GradedQuizRunner = dynamic(
  () => import("@/components/assessment/GradedQuizRunner").then((m) => m.GradedQuizRunner),
  {
    loading: () => (
      <div className="p-8 text-center text-muted-foreground animate-pulse text-sm">
        Đang tải bài trắc nghiệm…
      </div>
    ),
  },
);

const AutoGradedLabRunner = dynamic(
  () => import("@/components/assessment/AutoGradedLabRunner").then((m) => m.AutoGradedLabRunner),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 text-center text-muted-foreground animate-pulse text-sm">
        Đang tải môi trường thực hành…
      </div>
    ),
  },
);

const PeerAssignmentWorkspace = dynamic(
  () =>
    import("@/components/assessment/PeerAssignmentWorkspace").then(
      (m) => m.PeerAssignmentWorkspace,
    ),
  {
    loading: () => (
      <div className="p-8 text-center text-muted-foreground animate-pulse text-sm">
        Đang tải không gian nộp bài…
      </div>
    ),
  },
);

import {
  UniversalVideoPlayer,
  type UniversalVideoRef,
} from "@/components/player/UniversalVideoPlayer";
import { Check, Eye, ArrowRight, Sparkles, ChevronUp, ChevronDown, Lock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Surface } from "@/components/ui/Surface";
import { cn } from "@/lib/utils";

/** Reveals the answer explanation when it mounts below the fold of the quiz scroll area. */
function scrollExplanationIntoView(node: HTMLDivElement | null) {
  node?.scrollIntoView({ block: "nearest" });
}

interface VideoPlayerProps {
  videoRef: RefObject<UniversalVideoRef | HTMLVideoElement | any>;
  activeItem: LearningItem | null;
  userId?: string;
  initialTime?: number;
  initialMaxWatchedTime?: number;
  restrictForwardSeek?: boolean;
  onForwardSeekBlocked?: (maxWatchedSeconds: number) => void;
  pauseOnHidden?: boolean;
  onPausedByVisibility?: () => void;
  activeQuiz: InVideoQuiz | null;
  selectedOption: number | null;
  quizSubmitted: boolean;
  completedItemIds?: string[];
  onTimeUpdate: (currentTime?: number) => void;
  onSeeking?: () => void;
  onSeeked?: (currentTime: number) => void;
  onEnded?: () => void;
  onPlay?: () => void;
  onPause?: () => void;
  onSelectOption: (index: number) => void;
  onSubmitQuiz: () => void;
  onContinueVideo: () => void;
  onMarkComplete?: (itemId: string) => void | Promise<boolean | void>;
  isPreviewMode?: boolean;
  isPaidAccess?: boolean;
  onSelectAiPrompt?: (promptText: string) => void;
  onNextLesson?: () => void;
  onQuizActiveChange?: (active: boolean) => void;
  isPanelOpen?: boolean;
}

export function VideoPlayer({
  videoRef,
  activeItem,
  userId,
  initialTime = 0,
  initialMaxWatchedTime = 0,
  restrictForwardSeek = false,
  onForwardSeekBlocked,
  pauseOnHidden = false,
  onPausedByVisibility,
  activeQuiz,
  selectedOption,
  quizSubmitted,
  completedItemIds = [],
  onTimeUpdate,
  onSeeking,
  onSeeked,
  onEnded,
  onPlay,
  onPause,
  onSelectOption,
  onSubmitQuiz,
  onContinueVideo,
  onMarkComplete,
  isPreviewMode = false,
  isPaidAccess = true,
  onSelectAiPrompt,
  onNextLesson,
  onQuizActiveChange,
  isPanelOpen = false,
}: VideoPlayerProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const {
    scrollRef: centerScrollRef,
    canScrollUp: canCenterScrollUp,
    canScrollDown: canCenterScrollDown,
    handleScroll: handleCenterScroll,
  } = useScrollEdgeFade<HTMLDivElement>();

  // Compute dynamic HTML5 WebVTT caption URL fallback when no multi-language subtitle tracks exist
  const computedCaptionUrl = useMemo(() => {
    if (!activeItem) return "";
    const defaultSub =
      activeItem.subtitleTracks?.find((t) => t.isDefault && t.vttUrl) ??
      activeItem.subtitleTracks?.find((t) => t.isVisible && t.vttUrl);
    if (defaultSub?.vttUrl) {
      return defaultSub.vttUrl;
    }
    if ((activeItem as any).captionUrl) {
      return (activeItem as any).captionUrl;
    }
    // Fallback: Convert interactiveTranscripts from proto/database to a dynamic WebVTT Blob URL
    if (activeItem.interactiveTranscripts && activeItem.interactiveTranscripts.length > 0) {
      const vttLines = ["WEBVTT\n"];
      activeItem.interactiveTranscripts.forEach((t, idx) => {
        const nextT = activeItem.interactiveTranscripts[idx + 1];
        const startSec = t.timestampSeconds;
        const endSec = nextT ? nextT.timestampSeconds : startSec + 5;

        const formatTime = (sec: number) => {
          const h = Math.floor(sec / 3600)
            .toString()
            .padStart(2, "0");
          const m = Math.floor((sec % 3600) / 60)
            .toString()
            .padStart(2, "0");
          const s = (sec % 60).toFixed(3).padStart(6, "0");
          return `${h}:${m}:${s}`;
        };

        const formattedText = (() => {
          const trimmed = t.text.trim().replace(/\s+/g, " ");
          if (trimmed.length <= 48) return trimmed;
          const mid = Math.floor(trimmed.length / 2);
          let breakIndex = -1;
          for (let offset = 0; offset < 22; offset++) {
            if (
              trimmed[mid + offset] === " " ||
              [".", ",", ";", "?", "!"].includes(trimmed[mid + offset])
            ) {
              breakIndex = mid + offset;
              break;
            }
            if (
              trimmed[mid - offset] === " " ||
              [".", ",", ";", "?", "!"].includes(trimmed[mid - offset])
            ) {
              breakIndex = mid - offset;
              break;
            }
          }
          if (breakIndex !== -1) {
            return `${trimmed.slice(0, breakIndex).trim()}\n${trimmed.slice(breakIndex).trim()}`;
          }
          return trimmed;
        })();

        vttLines.push(`${idx + 1}`);
        vttLines.push(
          `${formatTime(startSec)} --> ${formatTime(endSec)} line:90% position:50% align:center`,
        );
        vttLines.push(formattedText);
        vttLines.push("");
      });
      const blob = new Blob([vttLines.join("\n")], { type: "text/vtt" });
      return URL.createObjectURL(blob);
    }
    return "";
  }, [activeItem]);

  if (!activeItem) {
    return (
      <div className="size-full flex items-center justify-center text-muted-foreground bg-card">
        {"Chọn bài học từ danh sách bên trái để bắt đầu."}
      </div>
    );
  }

  const isCompleted = completedItemIds.includes(activeItem.id);

  function renderLessonContent() {
    if (!activeItem) return null;

    // 0. Audit Mode Check for Graded Items (type 4: GRADED_QUIZ, 5: AUTO_GRADED_LAB, 6: PEER_REVIEW)
    if (
      !isPaidAccess &&
      !isPreviewMode &&
      (activeItem.type === 4 || activeItem.type === 5 || activeItem.type === 6)
    ) {
      return (
        <div className="w-full min-h-100 p-6 sm:p-10 flex flex-col items-center justify-center text-center bg-muted text-foreground rounded-xl border border-border shadow-xs space-y-6 animate-fade-in">
          <div className="size-16 rounded-full bg-warning/15 text-warning-text flex items-center justify-center shadow-inner">
            <Lock className="size-8 stroke-[2.5]" aria-hidden="true" />
          </div>

          <div className="max-w-md space-y-2">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-warning/15 text-warning-text border border-warning/30">
              CHẾ ĐỘ AUDIT (MIỄN PHÍ)
            </span>
            <h3 className="text-xl font-extrabold text-foreground tracking-tight">
              Bài kiểm tra tính điểm đã bị khóa
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Tài khoản của bạn đang ở chế độ Audit Mode (Miễn phí). Vui lòng nâng cấp LMS AI Plus
              hoặc mua khóa học / sử dụng mã Enterprise Key / Hỗ trợ tài chính để làm bài kiểm tra
              tính điểm này.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <Button
              variant="filled"
              size="lg"
              render={<Link href="/billing?tab=orders" />}
              className="font-bold text-xs sm:text-sm shadow-xs"
            >
              <Sparkles className="size-4 fill-current" aria-hidden="true" />
              Nâng cấp LMS AI Plus ngay
            </Button>
          </div>
        </div>
      );
    }

    // 1. Reading Item
    if (activeItem.type === 2) {
      return (
        <ReadingLessonView
          key={`${activeItem.id}:${userId || "anon"}`}
          item={activeItem}
          userId={userId}
          isCompleted={isCompleted}
          isPreviewMode={isPreviewMode}
          onMarkComplete={onMarkComplete}
        />
      );
    }

    // 2. Graded / Practice Quiz Item
    const isPracticeQuiz =
      activeItem.type === ItemType.PRACTICE_QUIZ || String(activeItem.type).includes("PRACTICE");
    const isGradedQuiz =
      activeItem.type === ItemType.GRADED_QUIZ ||
      (String(activeItem.type).includes("GRADED") && !String(activeItem.type).includes("AUTO"));

    if (isPracticeQuiz || isGradedQuiz) {
      return (
        <div className="w-full p-2 sm:p-4 text-foreground">
          <GradedQuizRunner
            key={activeItem.id}
            itemId={activeItem.id}
            title={activeItem.title}
            userId={userId}
            onComplete={() => onMarkComplete?.(activeItem.id)}
            isPreviewMode={isPreviewMode}
            isPractice={isPracticeQuiz}
            onQuizActiveChange={onQuizActiveChange}
          />
        </div>
      );
    }

    // 3. Auto-Graded Lab Item
    if (activeItem.type === 5) {
      return (
        <div className="w-full flex-1 flex flex-col min-h-0 p-1 sm:p-2 text-foreground">
          <AutoGradedLabRunner
            key={activeItem.id}
            itemId={activeItem.id}
            title={activeItem.title}
            starterCode={activeItem.starterCode}
            language={activeItem.language}
            userId={userId}
            testCasesJson={activeItem.testCasesJson}
            description={activeItem.readingMarkdown}
            onComplete={() => onMarkComplete?.(activeItem.id)}
          />
        </div>
      );
    }

    // 4. Peer Review Item
    if (activeItem.type === 6) {
      return (
        <div className="w-full flex-1 flex flex-col min-h-0 p-1 sm:p-2 text-foreground">
          <PeerAssignmentWorkspace
            key={activeItem.id}
            itemId={activeItem.id}
            title={activeItem.title}
            userId={userId}
            instructionsMarkdown={activeItem.readingMarkdown}
            rubricCriteriaJson={activeItem.rubricCriteriaJson}
            essayGradingMode={activeItem.essayGradingMode}
            requiredPeerReviews={activeItem.requiredPeerReviews}
            essayMaxAttempts={activeItem.essayMaxAttempts}
          />
        </div>
      );
    }

    return (
      <div className="w-full flex flex-col gap-3 min-h-0">
        <div
          className={cn(
            "w-full aspect-video shrink-0 lg:max-h-[min(54vh,calc(100vh-320px))] relative flex items-center justify-center bg-popover rounded-xl overflow-hidden shadow-xs transition-colors duration-[200ms] ease-default mx-auto",
            activeQuiz && "max-lg:min-h-[min(24rem,60dvh)] max-lg:max-h-[60dvh]",
          )}
        >
          <UniversalVideoPlayer
            key={activeItem.id}
            ref={videoRef}
            videoUrl={activeItem.videoUrl || ""}
            initialTime={initialTime}
            initialMaxWatchedTime={initialMaxWatchedTime}
            restrictForwardSeek={restrictForwardSeek}
            onForwardSeekBlocked={onForwardSeekBlocked}
            pauseOnHidden={pauseOnHidden}
            onPausedByVisibility={onPausedByVisibility}
            onTimeUpdate={onTimeUpdate}
            onSeeking={onSeeking}
            onSeeked={onSeeked}
            onPlay={onPlay}
            onPause={onPause}
            onEnded={() => {
              onEnded?.();
              onMarkComplete?.(activeItem.id);
            }}
            title={activeItem.title || "Video bài giảng"}
            captionUrl={computedCaptionUrl}
            subtitleTracks={activeItem.subtitleTracks}
            onNextLesson={onNextLesson}
            className="size-full object-contain"
          />

          {/* Floating Top Left Control Overlay for Video Preview Mode */}
          {isPreviewMode && (
            <div className="absolute top-4 left-4 z-20">
              <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-warning text-warning-foreground shadow-lg flex items-center gap-1.5 animate-pulse">
                <Eye className="size-3.5" aria-hidden="true" />
                <span>{"Chế độ Xem trước"}</span>
              </span>
            </div>
          )}

          {/* In-Video Quiz Overlay */}
          {activeQuiz && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-md z-30 flex items-center justify-center p-2 sm:p-4 animate-fade-in">
              <div className="bg-popover border border-border rounded-2xl max-w-2xl w-full max-h-full min-h-0 flex flex-col overflow-hidden shadow-2xl text-foreground">
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-x-3 border-b border-border px-4 py-2.5 sm:px-5">
                  <span className="text-xs font-extrabold text-primary uppercase tracking-wider">
                    In-Video Quiz ({activeQuiz.timestampSeconds}s)
                  </span>
                  <span className="text-xs text-muted-foreground font-mono">
                    {"Dừng video để kiểm tra"}
                  </span>
                </div>

                {/* Only this region scrolls, so the action button below always stays reachable */}
                <div
                  key={activeQuiz.timestampSeconds}
                  className="flex-1 min-h-0 overflow-y-auto px-4 py-3 sm:px-5 space-y-3"
                >
                  <h3 className="text-sm sm:text-base font-bold text-foreground wrap-break-word">
                    {activeQuiz.question}
                  </h3>

                  <div className="space-y-2">
                    {activeQuiz.options.map((option, idx) => {
                      const isSelected = selectedOption === idx;
                      const isCorrect = idx === activeQuiz.correctOptionIndex;
                      let optionStyle =
                        "border-border hover:border-primary text-foreground bg-background";

                      if (quizSubmitted) {
                        if (isCorrect) {
                          optionStyle = "border-success bg-success/15 text-success font-bold";
                        } else if (isSelected && !isCorrect) {
                          optionStyle =
                            "border-destructive bg-destructive/15 text-destructive font-bold";
                        }
                      } else if (isSelected) {
                        optionStyle =
                          "border-primary bg-primary-soft text-primary-soft-foreground font-bold";
                      }

                      return (
                        <Button
                          key={idx}
                          type="button"
                          variant="outlined"
                          disabled={quizSubmitted}
                          onClick={() => onSelectOption(idx)}
                          className={`w-full text-left p-3 rounded-xl border text-xs h-auto justify-between ${optionStyle}`}
                        >
                          <span className="min-w-0 wrap-break-word">{option}</span>
                          {quizSubmitted && isCorrect && (
                            <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
                          )}
                        </Button>
                      );
                    })}
                  </div>

                  {quizSubmitted && (
                    <div
                      ref={scrollExplanationIntoView}
                      className="p-3 rounded-xl bg-accent text-xs text-foreground space-y-1 wrap-break-word"
                    >
                      <span className="font-bold text-primary">{"Giải thích: "}</span>
                      <span>{activeQuiz.explanation}</span>
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex justify-end gap-3 border-t border-border px-4 py-2.5 sm:px-5">
                  {!quizSubmitted ? (
                    <Button
                      type="button"
                      onClick={onSubmitQuiz}
                      disabled={selectedOption === null}
                      className="px-5 py-2.5 rounded-full bg-primary hover:bg-primary-hover disabled:opacity-50 text-primary-foreground font-bold text-xs shadow-md"
                    >
                      {"Kiểm Tra Đáp Án"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      onClick={onContinueVideo}
                      className="px-5 py-2.5 rounded-full bg-success hover:bg-success-hover text-success-foreground font-bold text-xs shadow-md"
                    >
                      {"Tiếp Tục Xem Video"}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Video Lesson Title under video */}
        <div
          className={`w-full px-1 flex flex-wrap items-center justify-between gap-3 ${
            isPanelOpen ? "py-1.5 min-h-9 pr-36 lg:pr-0 lg:py-1" : "py-1"
          }`}
        >
          <h1
            className={`font-bold text-foreground tracking-tight ${
              isPanelOpen
                ? "text-sm sm:text-base lg:text-xl line-clamp-1 lg:line-clamp-none"
                : "text-lg sm:text-xl"
            }`}
          >
            {activeItem.title}
          </h1>
        </div>

        {/* Coursera-style AI Learning Prompts Surface ("Tìm hiểu sâu hơn về chủ đề này") - Only for Video Items */}
        <Surface
          variant="low"
          shape="2xl"
          className={isPanelOpen ? "hidden lg:block w-full my-1 p-4" : "w-full my-1 p-4"}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-foreground">
                Tìm hiểu sâu hơn về chủ đề này
              </span>
            </div>
            <IconButton
              type="button"
              variant="standard"
              size="xs"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="p-1 size-7 rounded-full text-muted-foreground hover:text-foreground hover:bg-popover"
              title={isExpanded ? "Thu gọn gợi ý AI" : "Mở rộng gợi ý AI"}
              aria-label={isExpanded ? "Thu gọn gợi ý AI" : "Mở rộng gợi ý AI"}
            >
              {isExpanded ? (
                <ChevronUp className="size-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4" aria-hidden="true" />
              )}
            </IconButton>
          </div>

          {isExpanded && (
            <div className="mt-3 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
              {[
                "Cho tôi câu hỏi thực hành",
                "Giải thích chủ đề này bằng các thuật ngữ đơn giản",
                "Cho tôi một bản tóm tắt",
                "Cho tôi ví dụ thực tế",
              ].map((text) => (
                <Button
                  key={text}
                  type="button"
                  variant="outlined"
                  size="sm"
                  onClick={() => onSelectAiPrompt?.(text)}
                  className="text-xs font-semibold px-3.5 py-2.5 rounded-xl bg-popover hover:bg-primary-soft text-foreground hover:text-primary border-border/40 hover:border-primary/40 shadow-2xs leading-snug w-full sm:w-fit h-auto justify-start text-left whitespace-normal"
                >
                  <span>{text}</span>
                </Button>
              ))}
            </div>
          )}
        </Surface>
      </div>
    );
  }

  return (
    <div className="size-full flex flex-col min-h-0 relative">
      {/* Top Floating Gradient Fade Overlay (Dynamically appears when scrolling down) */}
      <div
        className={`absolute top-0 inset-x-0 h-8 bg-gradient-to-b from-card via-card/80 to-transparent pointer-events-none z-20 transition-opacity duration-200 ${
          canCenterScrollUp ? "opacity-100" : "opacity-0"
        }`}
        aria-hidden="true"
      />

      {/* Scrollable Content Container - Native Scrollbar Hidden */}
      <div
        ref={centerScrollRef}
        onScroll={handleCenterScroll}
        className={`w-full flex-1 flex flex-col p-2 sm:p-3 min-h-0 overflow-y-auto scrollbar-none ${
          isPanelOpen ? "pb-2 lg:pb-14" : "pb-16 lg:pb-14"
        }`}
      >
        {renderLessonContent()}
      </div>

      {/* Bottom Floating Gradient Fade Overlay (Dynamically appears when content extends below) */}
      <div
        className={`absolute bottom-0 inset-x-0 h-8 bg-gradient-to-t from-card via-card/80 to-transparent pointer-events-none z-20 transition-opacity duration-200 ${
          canCenterScrollDown ? "opacity-100" : "opacity-0"
        }`}
        aria-hidden="true"
      />
    </div>
  );
}
