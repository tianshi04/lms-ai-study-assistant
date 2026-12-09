"use client";

import { useState } from "react";
import { AlertCircle, BookmarkPlus, Check, Play, Sparkles } from "lucide-react";
import { getRpcClient } from "@/lib/connect_client";
import { LearningService, type PersonalNote } from "@/gen/learning/v1/learning_pb";
import { formatTime } from "./utils";
import { Surface } from "@/components/ui/Surface";
import { Chip } from "@/components/ui/Chip";
import { Skeleton } from "@/components/ui/Skeleton";

export function PlayerToolLoadingCard({ label }: { label: string }) {
  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 border border-outline-variant/35 space-y-2 w-full"
    >
      <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
        <Sparkles className="w-3.5 h-3.5 text-primary animate-pulse shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <Skeleton className="h-8 w-3/4 rounded-lg" />
    </Surface>
  );
}

export function SaveNoteCard({
  courseId,
  itemId,
  content,
  comment,
  onNoteCreated,
}: {
  courseId: string;
  itemId?: string;
  content: string;
  comment: string;
  onNoteCreated?: (note: PersonalNote) => void;
}) {
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const isDisabled = !itemId || isSaved || isSaving;

  const handleSave = async () => {
    if (isDisabled) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const client = getRpcClient(LearningService);
      const res = await client.savePersonalNote({
        courseId,
        itemId,
        highlightedText: content,
        noteComment: comment,
      });
      if (res.note && onNoteCreated) {
        onNoteCreated(res.note);
      }
      setIsSaved(true);
    } catch {
      setSaveError("Không thể lưu ghi chú lúc này. Vui lòng thử lại.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 flex flex-col gap-2 border border-outline-variant/40 w-full"
    >
      <div className="text-xs text-on-surface-variant font-medium flex items-center gap-1.5">
        <BookmarkPlus className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
        <span>Gợi ý lưu vào Ghi chú cá nhân:</span>
      </div>
      <blockquote className="text-xs text-on-surface italic bg-surface/50 p-2 rounded-lg border-l-2 border-primary whitespace-pre-wrap break-words">
        &ldquo;{content}&rdquo;
      </blockquote>
      {saveError && (
        <div role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{saveError}</span>
        </div>
      )}
      <Chip
        type="button"
        variant="assist"
        disabled={isDisabled}
        onClick={handleSave}
        title={!itemId ? "Chọn một bài học để lưu ghi chú" : undefined}
        className={`w-fit max-w-full text-xs sm:text-xs font-semibold ${
          isSaved
            ? "bg-success/10 text-success border-success/30 cursor-default"
            : "bg-primary/10 hover:bg-primary/20 text-primary border-primary/20"
        }`}
        leadingIcon={
          isSaved ? (
            <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
          ) : (
            <BookmarkPlus className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
          )
        }
      >
        {!itemId
          ? "Chưa chọn bài học để lưu"
          : isSaved
            ? "Đã lưu vào Ghi chú của bạn"
            : isSaving
              ? "Đang lưu…"
              : saveError
                ? "Thử lưu lại"
                : "Lưu vào Ghi chú cá nhân"}
      </Chip>
    </Surface>
  );
}

export function TimestampSeekCard({
  seconds,
  label,
  reason,
  isFromPreviousLesson = false,
  onSeek,
}: {
  seconds: number;
  label?: string;
  reason?: string;
  isFromPreviousLesson?: boolean;
  onSeek?: (seconds: number) => void;
}) {
  const displayLabel = label || formatTime(seconds);
  return (
    <Surface
      variant="low"
      shape="xl"
      className="my-1.5 p-3 flex flex-col gap-2 border border-outline-variant/40 w-full"
    >
      <div className="text-xs text-on-surface-variant font-medium flex items-center gap-1.5">
        <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
        <span>{reason || "Gợi ý xem đoạn video liên quan:"}</span>
      </div>
      {onSeek && (
        <Chip
          type="button"
          variant="assist"
          disabled={isFromPreviousLesson}
          onClick={() => onSeek(seconds)}
          className="w-fit max-w-full bg-primary/10 hover:bg-primary/20 text-primary text-xs sm:text-xs font-semibold border-primary/20"
          leadingIcon={
            <Play className="w-3.5 h-3.5 fill-primary text-primary" aria-hidden="true" />
          }
        >
          {isFromPreviousLesson
            ? `Đoạn [${displayLabel}] (thuộc bài học trước)`
            : `Chuyển đến đoạn [${displayLabel}]`}
        </Chip>
      )}
    </Surface>
  );
}
