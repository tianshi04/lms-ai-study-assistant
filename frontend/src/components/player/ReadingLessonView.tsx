"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Clock, FileText } from "lucide-react";
import { renderMarkdown } from "@/components/ai/AIChatMarkdownRenderer";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { cn } from "@/lib/utils";
import {
  formatReadingCountdown,
  useReadingCompletionTimer,
} from "@/lib/hooks/useReadingCompletionTimer";
import type { LearningItem } from "@/gen/catalog/v1/catalog_pb";

export interface ReadingLessonViewProps {
  item: LearningItem;
  userId?: string;
  isCompleted: boolean;
  isPreviewMode: boolean;
  onMarkComplete?: (itemId: string) => void | Promise<boolean | void>;
}

export function ReadingLessonView({
  item,
  userId,
  isCompleted,
  isPreviewMode,
  onMarkComplete,
}: ReadingLessonViewProps) {
  const estimatedMinutes = item.estimatedMinutes || 0;
  const { requiredSeconds, remainingSeconds, progressPercent, isLocked, isPaused } =
    useReadingCompletionTimer({
      userId,
      itemId: item.id,
      estimatedMinutes,
      enabled: !isPreviewMode && !isCompleted,
      isCompleted,
    });

  const onMarkCompleteRef = useRef(onMarkComplete);
  useEffect(() => {
    onMarkCompleteRef.current = onMarkComplete;
  });

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const autoTriggeredItemRef = useRef<string | null>(null);
  const isSubmittingRef = useRef(false);
  const [failedAutoItemId, setFailedAutoItemId] = useState<string | null>(null);
  const isAutoCompleteFailed = failedAutoItemId === item.id;

  const submitCompletion = useCallback(async () => {
    const handler = onMarkCompleteRef.current;
    if (!handler || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      const result = await handler(item.id);
      if (isMountedRef.current && result === false) {
        setFailedAutoItemId(item.id);
      }
    } catch {
      if (isMountedRef.current) {
        setFailedAutoItemId(item.id);
      }
    } finally {
      isSubmittingRef.current = false;
    }
  }, [item.id]);

  useEffect(() => {
    if (isPreviewMode || isCompleted || requiredSeconds <= 0 || remainingSeconds > 0) {
      return;
    }
    if (!onMarkCompleteRef.current || autoTriggeredItemRef.current === item.id) {
      return;
    }
    autoTriggeredItemRef.current = item.id;
    void submitCompletion();
  }, [isPreviewMode, isCompleted, requiredSeconds, remainingSeconds, item.id, submitCompletion]);

  return (
    <div className="w-full p-4 sm:p-6 text-on-surface transition-colors duration-[200ms] ease-m3-emphasized">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Reading Header */}
        <div className="pb-4 border-b border-border">
          <h2 className="text-xl sm:text-2xl font-bold text-foreground flex items-start gap-3">
            <FileText
              className="size-6 sm:size-7 text-success shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span className="min-w-0">{item.title}</span>
            {isPreviewMode && (
              <Badge variant="warning" size="sm" className="shrink-0">
                {"Xem trước"}
              </Badge>
            )}
          </h2>
        </div>

        {/* Reading Markdown Content */}
        <div className="max-w-none leading-relaxed text-sm space-y-4">
          {renderMarkdown(item.readingMarkdown || "*Không có nội dung bài đọc.*")}
        </div>

        {/* Bottom Reading Completion Status */}
        {!isPreviewMode && (
          <div className="pt-6 border-t border-border">
            {isCompleted ? (
              <div className="rounded-xl bg-success/10 border border-success/20 px-4 py-3 flex items-center gap-2.5 text-sm font-medium text-success">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span>Đã hoàn thành bài đọc</span>
              </div>
            ) : requiredSeconds > 0 ? (
              <div className="rounded-xl bg-surface-container-low border border-border/80 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                    <Clock
                      className={cn(
                        "size-3.5 shrink-0",
                        isPaused ? "text-warning-text" : "text-primary",
                      )}
                      aria-hidden="true"
                    />
                    <span>
                      {isPaused
                        ? "Đã tạm dừng đếm thời gian đọc"
                        : isLocked
                          ? "Tiến độ thời gian đọc tối thiểu"
                          : isAutoCompleteFailed
                            ? "Đã đủ thời gian đọc tối thiểu"
                            : "Đang ghi nhận hoàn thành bài đọc…"}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      isPaused ? "text-warning-text" : "text-primary",
                    )}
                  >
                    {isLocked ? `Còn lại ${formatReadingCountdown(remainingSeconds)}` : "100%"}
                  </span>
                </div>
                <Progress.Linear
                  value={progressPercent}
                  label="Tiến độ thời gian đọc bài"
                  showStopIndicator={false}
                />
                {isAutoCompleteFailed ? (
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Không thể tự động lưu tiến độ. Vui lòng bấm nút bên cạnh để hoàn thành bài
                      đọc.
                    </p>
                    <Button
                      type="button"
                      variant="filled"
                      shape="round"
                      size="sm"
                      className="shrink-0 self-end sm:self-auto"
                      onClick={() => {
                        setFailedAutoItemId(null);
                        void submitCompletion();
                      }}
                    >
                      <Check className="size-4" aria-hidden="true" />
                      <span>Đánh dấu Hoàn thành bài đọc</span>
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Thời gian đọc chỉ được tính khi bạn đang mở trang này, tự động tạm dừng khi rời
                    tab hoặc cửa sổ khác và tự đánh dấu hoàn thành khi đếm đủ.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="filled"
                  shape="round"
                  size="md"
                  onClick={() => {
                    void submitCompletion();
                  }}
                >
                  <Check className="size-4" aria-hidden="true" />
                  <span>Đánh dấu Hoàn thành bài đọc</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
