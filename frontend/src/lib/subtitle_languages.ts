import {
  SubtitleSource,
  SubtitleVerificationStatus,
  type SubtitleTrack,
} from "@/gen/catalog/v1/catalog_pb";

export interface SubtitleLanguageOption {
  code: string;
  label: string;
  vietnameseName: string;
}

export const SUPPORTED_SUBTITLE_LANGUAGES: readonly SubtitleLanguageOption[] = [
  { code: "vi", label: "Tiếng Việt", vietnameseName: "Tiếng Việt" },
  { code: "en", label: "English", vietnameseName: "Tiếng Anh" },
  { code: "ja", label: "日本語", vietnameseName: "Tiếng Nhật" },
  { code: "ko", label: "한국어", vietnameseName: "Tiếng Hàn" },
  { code: "zh", label: "中文 (简体)", vietnameseName: "Tiếng Trung" },
  { code: "th", label: "ภาษาไทย", vietnameseName: "Tiếng Thái" },
  { code: "id", label: "Bahasa Indonesia", vietnameseName: "Tiếng Indonesia" },
  { code: "es", label: "Español", vietnameseName: "Tiếng Tây Ban Nha" },
  { code: "fr", label: "Français", vietnameseName: "Tiếng Pháp" },
  { code: "de", label: "Deutsch", vietnameseName: "Tiếng Đức" },
];

export interface SubtitleTrackItem {
  id: string;
  language: string;
  label: string;
  vttUrl: string;
  source: SubtitleSource;
  verificationStatus: SubtitleVerificationStatus;
  isDefault: boolean;
  isVisible: boolean;
  cueCount: number;
  contentVersion: number;
  sourceVersion: number;
  verifiedBy: string;
  verifiedAt: string;
}

export function protoTrackToItem(t: SubtitleTrack): SubtitleTrackItem {
  return {
    id: t.id || "",
    language: t.language || "vi",
    label: t.label || getSubtitleLanguageLabel(t.language || "vi"),
    vttUrl: t.vttUrl || "",
    source: t.source,
    verificationStatus: t.verificationStatus,
    isDefault: Boolean(t.isDefault),
    isVisible: Boolean(t.isVisible),
    cueCount: Number(t.cueCount || 0),
    contentVersion: Math.max(1, Number(t.contentVersion || 1)),
    sourceVersion: Number(t.sourceVersion || 0),
    verifiedBy: t.verifiedBy || "",
    verifiedAt: t.verifiedAt || "",
  };
}

export function getSubtitleLanguageLabel(code: string): string {
  const norm = code.trim().toLowerCase().split("-")[0];
  const found = SUPPORTED_SUBTITLE_LANGUAGES.find((l) => l.code === norm);
  return found ? found.label : norm.toUpperCase() || "Tiếng Việt";
}

export function isYouTubeVideoUrl(url: string): boolean {
  if (!url) return false;
  return /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/|shorts\/)|youtu\.be\/)[A-Za-z0-9_-]{11}/.test(
    url.trim(),
  );
}

export function formatCueTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function getSubtitleSourceLabel(source: SubtitleSource): string {
  switch (source) {
    case SubtitleSource.AUTO_YOUTUBE:
      return "YouTube";
    case SubtitleSource.AUTO_ASR:
      return "AI Whisper";
    case SubtitleSource.AUTO_TRANSLATED:
      return "AI Dịch";
    case SubtitleSource.MANUAL:
    default:
      return "Thủ công";
  }
}

export function getVerificationMeta(status: SubtitleVerificationStatus): {
  label: string;
  variant: "success" | "warning" | "muted";
} {
  switch (status) {
    case SubtitleVerificationStatus.VERIFIED:
      return { label: "Đã kiểm duyệt", variant: "success" };
    case SubtitleVerificationStatus.OUTDATED:
      return { label: "Bản gốc đã đổi", variant: "warning" };
    case SubtitleVerificationStatus.UNVERIFIED:
    default:
      return { label: "Chưa kiểm duyệt", variant: "warning" };
  }
}
