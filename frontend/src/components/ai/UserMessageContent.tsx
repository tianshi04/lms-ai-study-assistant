"use client";

import { FileText } from "lucide-react";
import { getMessageText } from "@/components/ai/utils";
import { stripPageContextBlock } from "@/lib/ai_activity_buffer";

interface AttachmentPartLike {
  type?: string;
  source?: {
    type?: string;
    value?: string;
    mimeType?: string;
  };
  metadata?: {
    filename?: string;
  };
}

/**
 * Renders text and multimodal attachments (image thumbnails & PDF chips) inside a user chat bubble.
 */
export function UserMessageContent({ content }: { content: unknown }) {
  const text = stripPageContextBlock(getMessageText(content));
  const parts = Array.isArray(content) ? (content as AttachmentPartLike[]) : [];
  const attachments = parts.filter((p) => p?.type === "image" || p?.type === "document");

  return (
    <div className="space-y-2">
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((part, idx) => {
            const filename = part.metadata?.filename;
            if (
              part.type === "image" &&
              part.source?.type === "data" &&
              part.source.value &&
              part.source.mimeType
            ) {
              const src = `data:${part.source.mimeType};base64,${part.source.value}`;
              return (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={`${filename ?? "img"}-${idx}`}
                  src={src}
                  alt={filename || "Ảnh đính kèm"}
                  className="max-h-36 max-w-48 rounded-xl object-cover border border-primary/20"
                />
              );
            }
            return (
              <span
                key={`${filename ?? "doc"}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-surface-container-lowest/80 px-2.5 py-1 text-xs font-medium text-on-surface border border-outline-variant/40"
              >
                <FileText className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="max-w-36 truncate">{filename || "Tài liệu PDF"}</span>
              </span>
            );
          })}
        </div>
      )}
      {text && <p className="whitespace-pre-wrap break-words leading-relaxed">{text}</p>}
    </div>
  );
}
