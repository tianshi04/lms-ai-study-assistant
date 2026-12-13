"use client";

export interface ChatAttachment {
  id: string;
  kind: "image" | "document";
  filename: string;
  mimeType: string;
  /** Raw base64 payload without data URL prefix (for AG-UI InputContentDataSource). */
  base64: string;
  /** Data URL for local image thumbnail preview. */
  previewUrl?: string;
}

export const MAX_CHAT_ATTACHMENTS = 4;
export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const SUPPORTED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export function isSupportedAttachmentFile(file: File): boolean {
  const mime = (file.type || "").toLowerCase();
  return SUPPORTED_IMAGE_MIMES.has(mime) || mime === "application/pdf";
}

export function readFileAsChatAttachment(file: File): Promise<ChatAttachment> {
  return new Promise((resolve, reject) => {
    if (!isSupportedAttachmentFile(file)) {
      reject(new Error(`Định dạng "${file.name}" chưa được hỗ trợ (chỉ hỗ trợ ảnh và PDF).`));
      return;
    }
    if (file.size > MAX_CHAT_ATTACHMENT_BYTES) {
      reject(new Error(`Tệp "${file.name}" vượt quá giới hạn 10MB.`));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx < 0) {
        reject(new Error(`Không thể đọc tệp "${file.name}".`));
        return;
      }
      const base64 = dataUrl.slice(commaIdx + 1);
      const mimeType = (file.type || "application/octet-stream").toLowerCase();
      const isImage = mimeType.startsWith("image/");
      resolve({
        id: crypto.randomUUID(),
        kind: isImage ? "image" : "document",
        filename: file.name || (isImage ? "screenshot.png" : "document.pdf"),
        mimeType,
        base64,
        previewUrl: isImage ? dataUrl : undefined,
      });
    };
    reader.onerror = () => reject(new Error(`Lỗi khi đọc tệp "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export type AgUiUserContentPart =
  | { type: "text"; text: string }
  | {
      type: "image";
      source: { type: "data"; value: string; mimeType: string };
      metadata?: { filename?: string };
    }
  | {
      type: "document";
      source: { type: "data"; value: string; mimeType: string };
      metadata?: { filename?: string };
    };

export function buildUserMessageContent(
  text: string,
  attachments: ChatAttachment[],
): string | AgUiUserContentPart[] {
  const trimmed = text.trim();
  if (attachments.length === 0) {
    return trimmed;
  }

  const parts: AgUiUserContentPart[] = [];
  if (trimmed) {
    parts.push({ type: "text", text: trimmed });
  }
  for (const att of attachments) {
    parts.push({
      type: att.kind,
      source: {
        type: "data",
        value: att.base64,
        mimeType: att.mimeType,
      },
      metadata: { filename: att.filename },
    });
  }
  return parts;
}
