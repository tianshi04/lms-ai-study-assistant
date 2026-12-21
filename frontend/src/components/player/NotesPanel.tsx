"use client";

import type { FormEvent, KeyboardEvent } from "react";
import { Trash2, StickyNote, Clock, Play } from "lucide-react";
import type { PersonalNote } from "@/gen/learning/v1/learning_pb";
import { usePlaybackTime } from "@/lib/playback_time_store";
import { Textarea } from "@/components/ui/Textarea";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState } from "@/components/ui/EmptyState";

interface NotesPanelProps {
  notes: PersonalNote[];
  isVideoItem?: boolean;
  highlightText: string;
  savingNote: boolean;
  noteError?: string;
  onHighlightTextChange: (val: string) => void;
  onSaveNote: (e: FormEvent) => void;
  onDeleteNote?: (noteId: string) => void;
  onSeekVideo?: (seconds: number) => void;
}

function formatTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

function CurrentTimestampBadge() {
  const currentTime = usePlaybackTime((t) => Math.max(0, Math.floor(t)));
  return (
    <div className="px-3.5 pt-3 pb-1 flex items-center gap-2">
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-primary-container/60 text-primary font-mono text-xs font-semibold tabular-nums">
        <Clock className="size-3 shrink-0" aria-hidden="true" />
        <span>{formatTimestamp(currentTime)}</span>
      </span>
      <span className="text-xs text-on-surface-variant">Mốc hiện tại</span>
    </div>
  );
}

export function NotesPanel({
  notes,
  isVideoItem = false,
  highlightText,
  savingNote,
  noteError,
  onHighlightTextChange,
  onSaveNote,
  onDeleteNote,
  onSeekVideo,
}: NotesPanelProps) {
  const canSubmit = !savingNote && highlightText.trim().length > 0;

  const handleShortcutKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && canSubmit) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <div className="w-full space-y-5">
      {/* Unified Single-Field Note Composer */}
      <form
        onSubmit={onSaveNote}
        className="w-full rounded-2xl border border-outline-variant/60 bg-surface-container-lowest shadow-xs transition duration-150 focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/15 overflow-hidden"
      >
        {isVideoItem && <CurrentTimestampBadge />}

        <div className="px-2 pt-1 pb-1.5">
          <Textarea
            variant="ghost"
            rows={3}
            placeholder={
              isVideoItem ? "Viết ghi chú tại mốc này…" : "Viết ghi chú cho bài học này…"
            }
            value={highlightText}
            onChange={(e) => onHighlightTextChange(e.target.value)}
            onKeyDown={handleShortcutKeyDown}
            className="min-h-20 px-1.5 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant/75 leading-relaxed"
          />
        </div>

        {noteError && (
          <p className="px-3.5 pb-2 text-xs font-medium text-destructive" role="alert">
            {noteError}
          </p>
        )}

        <div className="px-3.5 py-2.5 bg-surface-container-low/60 border-t border-outline-variant/40 flex items-center justify-between gap-2">
          <span className="text-xs text-on-surface-variant/80 font-mono select-none">
            Ctrl + Enter
          </span>
          <Button
            type="submit"
            disabled={!canSubmit}
            variant="filled"
            size="sm"
            shape="square"
            className="h-8 px-4 text-xs font-semibold shadow-2xs"
          >
            {savingNote ? "Đang lưu…" : "Lưu"}
          </Button>
        </div>
      </form>

      {/* Saved Notes List */}
      {notes.length === 0 ? (
        <EmptyState
          variant="embedded"
          size="sm"
          icon={<StickyNote className="size-5" aria-hidden="true" />}
          title="Chưa có ghi chú nào"
          description={
            isVideoItem
              ? "Ghi lại những điểm quan trọng tại mốc video hiện tại để ôn tập nhanh hơn."
              : "Ghi lại những điểm quan trọng trong bài học để ôn tập nhanh hơn."
          }
        />
      ) : (
        <div className="w-full space-y-3">
          <p className="text-xs font-semibold text-on-surface-variant px-0.5">
            {`Ghi chú trong bài (${notes.length})`}
          </p>
          <div className="w-full space-y-2.5">
            {notes.map((note) => (
              <article
                key={note.id}
                className="w-full group rounded-2xl border border-outline-variant/55 bg-surface-container-lowest p-3.5 space-y-2 shadow-2xs transition duration-150 hover:border-outline-variant/90 hover:shadow-xs"
              >
                <div className="flex items-center justify-between gap-2 min-h-6">
                  {note.timestampSeconds > 0 ? (
                    <ButtonPrimitive
                      type="button"
                      onClick={() => onSeekVideo?.(note.timestampSeconds)}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-primary-container/60 text-primary hover:bg-primary-container transition-colors duration-150 text-xs font-mono font-semibold tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      title="Nhảy tới mốc thời gian này trong video"
                    >
                      <Play className="size-2.5 fill-current shrink-0" aria-hidden="true" />
                      <span>{formatTimestamp(note.timestampSeconds)}</span>
                    </ButtonPrimitive>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-on-surface-variant">
                      <StickyNote className="size-3.5 text-primary/70" aria-hidden="true" />
                      <span>Ghi chú</span>
                    </span>
                  )}

                  {onDeleteNote && (
                    <IconButton
                      type="button"
                      variant="standard"
                      size="xs"
                      onClick={() => onDeleteNote(note.id)}
                      className="size-7 rounded-lg shrink-0 text-on-surface-variant hover:text-destructive hover:bg-destructive/10 focus-visible:text-destructive focus-visible:bg-destructive/10 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100 transition-[opacity,color,background-color] duration-150"
                      title="Xóa ghi chú này"
                      aria-label="Xóa ghi chú"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </IconButton>
                  )}
                </div>

                <p className="text-xs text-on-surface leading-relaxed whitespace-pre-wrap text-pretty">
                  {note.highlightedText}
                </p>

                {note.noteComment && (
                  <p className="text-xs text-on-surface-variant leading-relaxed whitespace-pre-wrap text-pretty">
                    {note.noteComment}
                  </p>
                )}
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
