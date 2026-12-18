"use client";

import type { Course } from "@/gen/catalog/v1/catalog_pb";
import type { LearningProgress } from "@/gen/learning/v1/learning_pb";

export interface TranscriptCueLike {
  timestampSeconds: number;
  text: string;
}

export const TRANSCRIPT_CONTEXT_MAX_CHARS = 4000;
export const READING_CONTEXT_MAX_CHARS = 4000;
export const READING_OUTLINE_MAX_CHARS = 600;
export const COURSE_OUTLINE_MAX_CHARS = 2400;
export const PLAYBACK_CONTEXT_BUCKET_SECONDS = 15;

export function formatTime(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safeSeconds / 3600);
  const mins = Math.floor((safeSeconds % 3600) / 60);
  const secs = safeSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

function parseTimestampPrefix(line: string): number | null {
  const match = line.match(/^\[(\d{1,2}):(\d{2})(?::(\d{2}))?\]/);
  if (!match) return null;
  if (match[3] !== undefined) {
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

function buildSlidingWindowFromEntries(
  entries: { timestampSeconds: number | null; line: string }[],
  currentTimeSeconds: number,
  maxChars: number,
): string {
  if (entries.length === 0) return "";

  const fullText = entries.map((e) => e.line).join("\n");
  if (fullText.length <= maxChars) {
    return fullText;
  }

  // Find anchor cue closest to current playback timestamp
  let anchorIdx = 0;
  let bestDiff = Number.POSITIVE_INFINITY;
  let hasAnyTimestamp = false;

  for (let i = 0; i < entries.length; i++) {
    const ts = entries[i].timestampSeconds;
    if (ts !== null) {
      hasAnyTimestamp = true;
      const diff = Math.abs(ts - currentTimeSeconds);
      if (diff < bestDiff) {
        bestDiff = diff;
        anchorIdx = i;
      }
    }
  }

  if (!hasAnyTimestamp) {
    return truncateAtBoundary(fullText, maxChars);
  }

  const headMarker = "... [đoạn trước đã rút gọn]\n";
  const tailMarker = "\n... [đoạn sau đã rút gọn]";
  const budget = Math.max(200, maxChars - headMarker.length - tailMarker.length);

  let left = anchorIdx;
  let right = anchorIdx;
  let usedChars = entries[anchorIdx].line.length;

  // Expand outward around the anchor, slightly favoring preceding context (2 back : 1 forward)
  let step = 0;
  while (left > 0 || right < entries.length - 1) {
    const preferLeft = step % 3 !== 2;
    let moved = false;

    if (preferLeft && left > 0) {
      const candidateLen = entries[left - 1].line.length + 1;
      if (usedChars + candidateLen <= budget) {
        left -= 1;
        usedChars += candidateLen;
        moved = true;
      }
    }

    if (!moved && right < entries.length - 1) {
      const candidateLen = entries[right + 1].line.length + 1;
      if (usedChars + candidateLen <= budget) {
        right += 1;
        usedChars += candidateLen;
        moved = true;
      }
    }

    if (!moved && !preferLeft && left > 0) {
      const candidateLen = entries[left - 1].line.length + 1;
      if (usedChars + candidateLen <= budget) {
        left -= 1;
        usedChars += candidateLen;
        moved = true;
      }
    }

    if (!moved) break;
    step += 1;
  }

  const snippet = entries
    .slice(left, right + 1)
    .map((e) => e.line)
    .join("\n");

  const prefix = left > 0 ? headMarker : "";
  const suffix = right < entries.length - 1 ? tailMarker : "";
  return `${prefix}${snippet}${suffix}`;
}

export function truncateAtBoundary(text: string, maxChars: number): string {
  if (!text || text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastNewline = slice.lastIndexOf("\n");
  if (lastNewline > maxChars * 0.6) {
    return `${slice.slice(0, lastNewline)}\n... [nội dung còn lại đã rút gọn]`;
  }
  return `${slice}...`;
}

/**
 * Build transcript context for the AI tutor:
 * - Returns full transcript if within `maxChars`.
 * - When exceeding `maxChars`, extracts a sliding window centered around `currentTimeSeconds`.
 */
export function buildTranscriptContextWindow(
  interactiveTranscripts: readonly TranscriptCueLike[] | undefined,
  transcriptText: string | undefined,
  currentTimeSeconds: number,
  maxChars = TRANSCRIPT_CONTEXT_MAX_CHARS,
): string {
  if (interactiveTranscripts && interactiveTranscripts.length > 0) {
    const entries = interactiveTranscripts.map((t) => ({
      timestampSeconds: t.timestampSeconds,
      line: `[${formatTime(t.timestampSeconds)}] ${t.text}`,
    }));
    return buildSlidingWindowFromEntries(entries, currentTimeSeconds, maxChars);
  }

  if (transcriptText && transcriptText.trim()) {
    const lines = transcriptText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const entries = lines.map((line) => ({
      timestampSeconds: parseTimestampPrefix(line.trim()),
      line,
    }));
    return buildSlidingWindowFromEntries(entries, currentTimeSeconds, maxChars);
  }

  return "";
}

export function getItemTypeName(type: number | undefined): string {
  switch (type) {
    case 1:
      return "Video bài giảng";
    case 2:
      return "Bài đọc (Reading)";
    case 3:
      return "Bài tập thực hành (Practice Quiz)";
    case 4:
      return "Bài kiểm tra tính điểm (Graded Quiz)";
    case 5:
      return "Bài thực hành Lab";
    case 6:
      return "Đánh giá ngang hàng (Peer Review)";
    default:
      return "Bài học";
  }
}

/**
 * Extracts Markdown headings (#, ##, ###) with 1-indexed line numbers so the AI
 * can jump directly to any section of a long reading via `read_file(path, start_line)`.
 */
export function buildReadingOutline(
  markdown: string | undefined,
  maxChars = READING_OUTLINE_MAX_CHARS,
): string {
  if (!markdown || markdown.length <= READING_CONTEXT_MAX_CHARS) return "";
  const lines = markdown.split(/\r?\n/);
  const headings: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? "";
    if (/^#{1,3}\s+\S/.test(line)) {
      headings.push(`L${i + 1}: ${line}`);
    }
  }
  if (headings.length === 0) return "";
  return truncateAtBoundary(headings.join(" | "), maxChars);
}

/**
 * Builds a compact, static syllabus outline for the course (safe to place in System Prompt
 * without invalidating KV-Cache as the learner watches videos or switches lessons).
 * Includes virtual paths for Video/Reading items so `read_file` can jump directly.
 */
export function buildCourseOutlineSummary(
  course: Course | null | undefined,
  isItemLocked?: (itemId: string) => boolean,
  maxChars = COURSE_OUTLINE_MAX_CHARS,
): string {
  const modules = course?.weekModules ?? [];
  if (modules.length === 0) return "";

  const lines: string[] = [];
  for (let i = 0; i < modules.length; i += 1) {
    const mod = modules[i];
    const modTitle = (mod.title || `Tuần ${i + 1}`).trim();
    const itemEntries: string[] = [];
    for (const lesson of mod.lessons ?? []) {
      for (const item of lesson.items ?? []) {
        const title = (item.title || "").trim();
        if (!title) continue;
        if (item.id && isItemLocked?.(item.id)) {
          itemEntries.push(`${title} (chưa mở khóa)`);
        } else if (item.id && item.type === 2) {
          itemEntries.push(`${title} (/course/lessons/${item.id}/reading.md)`);
        } else if (item.id && item.type === 1) {
          itemEntries.push(`${title} (/course/lessons/${item.id}/transcript.vtt)`);
        } else {
          itemEntries.push(title);
        }
      }
    }
    const line =
      itemEntries.length > 0 ? `- ${modTitle}: ${itemEntries.join("; ")}` : `- ${modTitle}`;
    lines.push(line);
  }

  return truncateAtBoundary(lines.join("\n"), maxChars);
}

/**
 * Summarizes learner progress in the current course for dynamic `<page_context>`.
 */
export function buildProgressSummary(
  course: Course | null | undefined,
  progress: LearningProgress | null | undefined,
): { completedCount: number; totalItems: number; overallPercent: number } | null {
  if (!progress) return null;
  let totalItems = 0;
  for (const mod of course?.weekModules ?? []) {
    for (const lesson of mod.lessons ?? []) {
      totalItems += lesson.items?.length ?? 0;
    }
  }
  const completedCount = progress.completedItemIds?.length ?? 0;
  const overallPercent = Math.round(progress.overallProgressPercent ?? 0);
  return {
    completedCount,
    totalItems,
    overallPercent,
  };
}

export { getMessageText } from "@/components/ai/utils";
