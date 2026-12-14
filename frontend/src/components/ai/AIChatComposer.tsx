"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, FileText, Mic, MicOff, Plus, X, Zap } from "lucide-react";
import { ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { Textarea } from "@/components/ui/Textarea";
import { AIStopButton } from "@/components/ai/AIChatStatusControls";
import type { FollowUpSuggestionItem } from "@/components/ai/tools/useFollowUpSuggestionsTool";
import {
  MAX_CHAT_ATTACHMENTS,
  readFileAsChatAttachment,
  type ChatAttachment,
} from "@/lib/ai_attachments";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { cn } from "@/lib/utils";

export interface AIChatComposerProps {
  value: string;
  onChange: (next: string) => void;
  attachments: ChatAttachment[];
  onAttachmentsChange: (next: ChatAttachment[]) => void;
  onSubmit: () => void;
  onStop: () => void;
  isRunning: boolean;
  placeholder?: string;
  ariaLabel?: string;
  canScrollDown?: boolean;
  onScrollToBottom?: () => void;
  followUpSuggestions?: FollowUpSuggestionItem[];
  onSelectSuggestion?: (prompt: string) => void;
  autoApproveWrites?: boolean;
  onAutoApproveWritesChange?: (enabled: boolean) => void;
}

/**
 * Shared chat composer supporting:
 * - Auto-growing textarea with Enter to send & Shift+Enter for newline (IME-safe)
 * - Multimodal attachments (image paste Ctrl+V, drag-and-drop, file picker for images & PDFs)
 * - Web Speech API (`vi-VN`) voice-to-text mic button (hidden on unsupported browsers)
 */
export function AIChatComposer({
  value,
  onChange,
  attachments,
  onAttachmentsChange,
  onSubmit,
  onStop,
  isRunning,
  placeholder = "Hỏi tôi bất cứ điều gì…",
  ariaLabel = "Nhập câu hỏi cho Trợ lý AI",
  canScrollDown = false,
  onScrollToBottom,
  followUpSuggestions,
  onSelectSuggestion,
  autoApproveWrites = false,
  onAutoApproveWritesChange,
}: AIChatComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);

  const valueRef = useRef(value);
  valueRef.current = value;

  const {
    isSupported: voiceSupported,
    isListening,
    error: voiceError,
    clearError: clearVoiceError,
    toggleListening,
    stopListening,
  } = useVoiceInput({
    lang: "vi-VN",
    getBaseText: () => valueRef.current,
    onTranscriptChange: (nextFullText) => {
      onChange(nextFullText);
    },
  });

  // Auto-grow textarea up to ~120px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [value]);

  const handleAddFiles = useCallback(
    async (files: FileList | File[]) => {
      setAttachError(null);
      const list = Array.from(files);
      if (list.length === 0) return;

      const remaining = MAX_CHAT_ATTACHMENTS - attachments.length;
      if (remaining <= 0) {
        setAttachError(`Chỉ đính kèm tối đa ${MAX_CHAT_ATTACHMENTS} tệp mỗi lượt.`);
        return;
      }

      const nextItems: ChatAttachment[] = [];
      for (const file of list.slice(0, remaining)) {
        try {
          const item = await readFileAsChatAttachment(file);
          nextItems.push(item);
        } catch (err) {
          setAttachError(err instanceof Error ? err.message : "Không thể đính kèm tệp.");
        }
      }
      if (nextItems.length > 0) {
        onAttachmentsChange([...attachments, ...nextItems]);
      }
    },
    [attachments, onAttachmentsChange],
  );

  const handleRemoveAttachment = useCallback(
    (id: string) => {
      onAttachmentsChange(attachments.filter((att) => att.id !== id));
      setAttachError(null);
    },
    [attachments, onAttachmentsChange],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of items) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void handleAddFiles(pastedFiles);
      }
    },
    [handleAddFiles],
  );

  const submitComposer = useCallback(() => {
    if (isListening) {
      stopListening();
    }
    clearVoiceError();
    onSubmit();
  }, [clearVoiceError, isListening, onSubmit, stopListening]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        if (!isRunning && (value.trim() || attachments.length > 0)) {
          submitComposer();
        }
      }
    },
    [attachments.length, isRunning, submitComposer, value],
  );

  const canSend = !isRunning && (value.trim().length > 0 || attachments.length > 0);
  const showFollowUpSuggestions =
    !isRunning &&
    value.trim().length === 0 &&
    attachments.length === 0 &&
    Array.isArray(followUpSuggestions) &&
    followUpSuggestions.length > 0 &&
    typeof onSelectSuggestion === "function";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) submitComposer();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer?.files?.length) {
          void handleAddFiles(e.dataTransfer.files);
        }
      }}
      autoComplete="off"
      aria-label="Khung gửi tin nhắn cho Trợ lý AI"
      className="p-3 bg-surface-container-lowest flex flex-col gap-2 shrink-0 relative z-20"
    >
      {/* Bottom Floating Gradient Fade Overlay */}
      <div
        className={cn(
          "absolute bottom-full inset-x-0 h-10 bg-gradient-to-t from-surface-container-lowest via-surface-container-lowest/80 to-transparent pointer-events-none z-20 transition-opacity duration-200",
          canScrollDown ? "opacity-100" : "opacity-0",
        )}
        aria-hidden="true"
      />

      {/* Scroll-to-Bottom Floating Button */}
      {onScrollToBottom && (
        <ButtonPrimitive
          type="button"
          onClick={onScrollToBottom}
          aria-label="Cuộn xuống tin nhắn mới nhất"
          title="Cuộn xuống cuối"
          tabIndex={canScrollDown ? 0 : -1}
          aria-hidden={!canScrollDown}
          className={cn(
            "absolute -top-10 left-1/2 -translate-x-1/2 z-30 size-8 rounded-full inline-flex items-center justify-center bg-surface-container-lowest text-on-surface border border-outline-variant/60 shadow-md hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 transition-[opacity,transform,background-color] duration-150 cursor-pointer",
            canScrollDown
              ? "opacity-100 translate-y-0 pointer-events-auto"
              : "opacity-0 translate-y-1 pointer-events-none",
          )}
        >
          <ArrowDown className="size-4" aria-hidden="true" />
        </ButtonPrimitive>
      )}

      {/* Hidden File Input (utility control) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleAddFiles(e.target.files);
          }
          e.target.value = "";
        }}
      />

      {/* Pinned Single-Row Follow-Up Suggestion Chips (auto-hides on typing, attachment, or AI run) */}
      {showFollowUpSuggestions && (
        <div
          role="group"
          aria-label="Gợi ý câu hỏi tiếp theo"
          className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
        >
          {followUpSuggestions.map((item) => (
            <Chip
              key={`${item.title}-${item.message}`}
              type="button"
              variant="suggestion"
              elevation="flat"
              onClick={() => onSelectSuggestion(item.message)}
            >
              {item.title}
            </Chip>
          ))}
        </div>
      )}

      <p className="text-xs text-center text-on-surface-variant/70">AI có thể mắc sai sót.</p>

      {/* 2-Row Stacked Composer Card (ChatGPT / Claude / Gemini / CopilotKit v2 pattern) */}
      <div
        className={cn(
          "flex flex-col gap-1.5 bg-surface-container-low border rounded-2xl px-3 pt-2.5 pb-2 focus-within:ring-2 transition-colors",
          isDragging
            ? "border-primary bg-primary/5 focus-within:border-primary focus-within:ring-primary/20"
            : autoApproveWrites
              ? "border-warning/70 focus-within:border-warning focus-within:ring-warning/25"
              : "border-outline-variant/40 focus-within:border-primary focus-within:ring-primary/20",
        )}
      >
        {/* Inside-card Attachment Previews */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-1">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="relative group inline-flex items-center gap-1.5 rounded-xl bg-surface-container-lowest border border-outline-variant/40 p-1 pr-6 max-w-44"
              >
                {att.kind === "image" && att.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={att.previewUrl}
                    alt={att.filename}
                    className="size-8 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <div className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <FileText className="size-4" aria-hidden="true" />
                  </div>
                )}
                <span className="text-xs text-on-surface truncate">{att.filename}</span>
                <IconButton
                  type="button"
                  variant="standard"
                  size="xs"
                  onClick={() => handleRemoveAttachment(att.id)}
                  aria-label={`Gỡ tệp ${att.filename}`}
                  className="absolute right-0.5 top-1/2 -translate-y-1/2 size-5"
                >
                  <X className="size-3" aria-hidden="true" />
                </IconButton>
              </div>
            ))}
          </div>
        )}

        {(attachError || voiceError) && (
          <p role="alert" className="text-xs text-destructive px-1">
            {attachError ?? voiceError}
          </p>
        )}

        {/* Row 1: Full-width auto-grow textarea */}
        <Textarea
          ref={textareaRef}
          variant="ghost"
          rows={1}
          value={value}
          onChange={(e) => {
            if (voiceError) clearVoiceError();
            onChange(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={isListening ? "Đang lắng nghe giọng nói tiếng Việt…" : placeholder}
          aria-label={ariaLabel}
          autoComplete="off"
          autoCorrect="off"
          data-form-type="other"
          data-1p-ignore
          data-lpignore="true"
          spellCheck={false}
          containerClassName="w-full space-y-0"
          className="max-h-30"
        />

        {/* Row 2: Bottom Action Toolbar (Attach left, Voice + Send right) */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1">
            <IconButton
              type="button"
              variant="standard"
              size="xs"
              onClick={() => fileInputRef.current?.click()}
              disabled={attachments.length >= MAX_CHAT_ATTACHMENTS}
              className="size-8 shrink-0"
              title="Đính kèm ảnh hoặc PDF (có thể dán Ctrl+V hoặc kéo thả)"
              aria-label="Đính kèm ảnh hoặc PDF"
            >
              <Plus className="size-4" aria-hidden="true" />
            </IconButton>

            {onAutoApproveWritesChange && (
              <ButtonPrimitive
                type="button"
                onClick={() => onAutoApproveWritesChange(!autoApproveWrites)}
                className={cn(
                  "inline-flex items-center justify-center rounded-full text-xs font-medium transition-colors cursor-pointer select-none shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2",
                  autoApproveWrites
                    ? "h-8 px-2.5 gap-1 bg-warning/15 text-warning-text border border-warning/45 hover:bg-warning/25"
                    : "size-8 text-on-surface-variant hover:bg-on-surface-variant/10 active:bg-on-surface-variant/15",
                )}
                title={
                  autoApproveWrites
                    ? "Đang tự chạy thao tác ghi trong phiên này · vẫn hỏi khi gửi thông báo/thanh toán (bấm để tắt)"
                    : "Bật tự chạy thao tác ghi trong phiên này (vẫn hỏi khi gửi thông báo/thanh toán)"
                }
                aria-label={
                  autoApproveWrites
                    ? "Tắt chế độ tự chạy thao tác ghi"
                    : "Bật chế độ tự chạy thao tác ghi trong phiên này"
                }
                aria-pressed={autoApproveWrites}
              >
                <Zap
                  className={cn("shrink-0", autoApproveWrites ? "size-3.5 fill-current" : "size-4")}
                  aria-hidden="true"
                />
                {autoApproveWrites && <span>Tự chạy</span>}
              </ButtonPrimitive>
            )}
          </div>

          <div className="flex items-center gap-1">
            {voiceSupported && (
              <IconButton
                type="button"
                variant={isListening ? "filled" : "standard"}
                size="xs"
                onClick={toggleListening}
                className="size-8 shrink-0"
                title={isListening ? "Dừng ghi âm giọng nói" : "Nhập bằng giọng nói (tiếng Việt)"}
                aria-label={isListening ? "Dừng ghi âm giọng nói" : "Nhập bằng giọng nói"}
              >
                {isListening ? (
                  <MicOff className="size-4 animate-pulse" aria-hidden="true" />
                ) : (
                  <Mic className="size-4" aria-hidden="true" />
                )}
              </IconButton>
            )}

            {isRunning ? (
              <AIStopButton onClick={onStop} />
            ) : (
              <IconButton
                type="submit"
                variant="filled"
                size="xs"
                disabled={!canSend}
                className="size-8 shrink-0"
                title="Gửi tin nhắn (Enter · Shift+Enter xuống dòng)"
                aria-label="Gửi tin nhắn"
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
