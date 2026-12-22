"use client";

import type { Course } from "@/gen/catalog/v1/catalog_pb";
import type { LearningProgress } from "@/gen/learning/v1/learning_pb";

export const READING_CONTEXT_MAX_CHARS = 4000;
export const READING_OUTLINE_MAX_CHARS = 600;
export const COURSE_OUTLINE_MAX_CHARS = 2400;

export function truncateAtBoundary(text: string, maxChars: number): string {
  if (!text || text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastNewline = slice.lastIndexOf("\n");
  if (lastNewline > maxChars * 0.6) {
    return `${slice.slice(0, lastNewline)}\n... [nội dung còn lại đã rút gọn]`;
  }
  return `${slice}...`;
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
