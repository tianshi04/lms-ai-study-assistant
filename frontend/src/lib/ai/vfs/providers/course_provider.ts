"use client";

import type { Course, LearningItem } from "@/gen/catalog/v1/catalog_pb";
import type { LearningProgress, PersonalNote } from "@/gen/learning/v1/learning_pb";
import { parseVTT } from "@/lib/vtt_parser";
import { formatTime } from "@/components/player/ai/utils";
import type { VfsEntry, VfsMountProvider, VfsSearchFile, VfsSearchableResult } from "../types";

export interface VfsTranscriptCue {
  timestampSeconds: number;
  text: string;
}

export interface CourseMountSource {
  getCourse: () => Course | null | undefined;
  getProgress: () => LearningProgress | null | undefined;
  getNotes: () => readonly PersonalNote[];
  /** Returns true when an item is locked by Audit Mode (!isPaidAccess) or sequential week locks. */
  isItemLocked: (itemId: string) => boolean;
  /** True when Instructor/Admin is viewing the course in `?preview=true` mode. */
  isPreviewMode: () => boolean;
  vttCache: Map<string, VfsTranscriptCue[]>;
}

/**
 * Computes the virtual read-only path strictly for Video (type 1) and Reading (type 2) items.
 * Quiz/Lab/PeerReview items (type 3/4/5/6) are never mounted (Poka-Yoke security boundary).
 */
export function getVirtualLessonPath(item: LearningItem): string | null {
  if (!item?.id) return null;
  if (item.type === 2) {
    return `/course/lessons/${item.id}/reading.md`;
  }
  if (item.type === 1) {
    return `/course/lessons/${item.id}/transcript.vtt`;
  }
  return null;
}

function findItemById(course: Course | null | undefined, itemId: string): LearningItem | null {
  for (const mod of course?.weekModules ?? []) {
    for (const lesson of mod.lessons ?? []) {
      for (const item of lesson.items ?? []) {
        if (item.id === itemId) return item;
      }
    }
  }
  return null;
}

function getDefaultVttUrl(item: LearningItem): string {
  const tracks = item.subtitleTracks ?? [];
  const picked =
    tracks.find((t) => t.isDefault && Boolean(t.vttUrl)) ??
    tracks.find((t) => t.isVisible && Boolean(t.vttUrl));
  return picked?.vttUrl ?? "";
}

async function resolveVideoTranscriptLines(
  item: LearningItem,
  vttCache: Map<string, VfsTranscriptCue[]>,
): Promise<string[]> {
  const cached = vttCache.get(item.id);
  if (cached && cached.length > 0) {
    return cached.map((c) => `[${formatTime(c.timestampSeconds)}] ${c.text}`);
  }

  const vttUrl = getDefaultVttUrl(item);
  if (vttUrl) {
    try {
      const res = await fetch(vttUrl);
      if (res.ok) {
        const raw = await res.text();
        const parsed = parseVTT(raw).map((cue) => ({
          timestampSeconds: cue.startTime,
          text: cue.text,
        }));
        if (parsed.length > 0) {
          vttCache.set(item.id, parsed);
          return parsed.map((c) => `[${formatTime(c.timestampSeconds)}] ${c.text}`);
        }
      }
    } catch {
      // Fall back to interactiveTranscripts
    }
  }

  if (item.interactiveTranscripts && item.interactiveTranscripts.length > 0) {
    return item.interactiveTranscripts.map((t) => `[${formatTime(t.timestampSeconds)}] ${t.text}`);
  }

  return [];
}

function buildSyllabusLines(
  course: Course | null | undefined,
  isItemLocked: (itemId: string) => boolean,
): string[] {
  const modules = course?.weekModules ?? [];
  if (modules.length === 0) return [];
  const lines: string[] = [`# ${course?.title || "Khóa học"}`];
  for (let i = 0; i < modules.length; i += 1) {
    const mod = modules[i];
    lines.push(`- ${mod.title || `Tuần ${i + 1}`}:`);
    for (const lesson of mod.lessons ?? []) {
      for (const item of lesson.items ?? []) {
        const locked = Boolean(item.id && isItemLocked(item.id));
        const vPath = locked ? null : getVirtualLessonPath(item);
        if (locked) {
          lines.push(`  - ${item.title} (Chưa mở khóa)`);
        } else {
          lines.push(vPath ? `  - ${vPath} — ${item.title}` : `  - ${item.title}`);
        }
      }
    }
  }
  return lines;
}

function buildNotesLines(
  course: Course | null | undefined,
  notes: readonly PersonalNote[],
): string[] {
  if (notes.length === 0) return [];
  const titleById = new Map<string, string>();
  for (const mod of course?.weekModules ?? []) {
    for (const lesson of mod.lessons ?? []) {
      for (const item of lesson.items ?? []) {
        if (item.id && item.title) titleById.set(item.id, item.title);
      }
    }
  }
  const lines: string[] = ["# Ghi chú cá nhân của học viên"];
  for (const n of notes) {
    const label = n.itemId ? (titleById.get(n.itemId) ?? n.itemId) : "Khóa học";
    const highlight = (n.highlightedText || "").replace(/\s+/g, " ").trim();
    const comment = (n.noteComment || "").replace(/\s+/g, " ").trim();
    const parts = [highlight, comment ? `Ghi chú: ${comment}` : ""].filter(Boolean);
    if (parts.length > 0) {
      lines.push(`- [${label}]: ${parts.join(" — ")}`);
    }
  }
  return lines;
}

/**
 * Mounts `/course` inside `/learn/[courseId]` with strict access enforcement:
 * - Enforces Audit Mode (`!isPaidAccess`) and sequential week locks via `isItemLocked(itemId)`.
 * - Blocks `/course/notes.md` and `/course/progress.json` in Instructor Preview mode.
 * - Wraps learner-authored `/course/notes.md` in `<untrusted_student_submission>`.
 * - Never mounts quiz answers, rubrics, or `test_cases_json`.
 */
export function createCourseMountProvider(source: CourseMountSource): VfsMountProvider {
  return {
    mountPoint: "/course",
    tier: "session",
    description:
      "Active course syllabus, progress, personal notes (`/course/notes.md`), and unlocked lesson readings/transcripts",
    getUntrustedTag(relativePath: string) {
      return relativePath === "notes.md" ? "untrusted_student_submission" : undefined;
    },
    checkAccess(relativePath: string) {
      if (
        source.isPreviewMode() &&
        (relativePath === "notes.md" || relativePath === "progress.json")
      ) {
        return {
          allowed: false,
          reason: "Personal notes and learner progress are unavailable in instructor preview mode.",
        };
      }
      const lessonMatch = relativePath.match(/^lessons\/([^/]+)(?:\/|$)/);
      if (lessonMatch && source.isItemLocked(lessonMatch[1])) {
        return {
          allowed: false,
          reason:
            "This lesson is currently locked (requires upgrading from Audit Mode or completing previous weeks first).",
        };
      }
      return { allowed: true };
    },
    listEntries(relativePath: string): VfsEntry[] | null {
      const course = source.getCourse();
      if (!relativePath) {
        const entries: VfsEntry[] = [
          {
            path: "syllabus.md",
            kind: "file",
            description: "Course syllabus with unlocked lesson paths",
          },
          { path: "lessons", kind: "dir", description: "Unlocked lesson readings and transcripts" },
        ];
        if (!source.isPreviewMode()) {
          entries.push(
            { path: "progress.json", kind: "file", description: "Course completion progress" },
            {
              path: "notes.md",
              kind: "file",
              description: "Learner's personal notes across this course",
            },
          );
        }
        return entries;
      }

      if (relativePath === "lessons") {
        const entries: VfsEntry[] = [];
        for (const mod of course?.weekModules ?? []) {
          for (const lesson of mod.lessons ?? []) {
            for (const item of lesson.items ?? []) {
              if (source.isItemLocked(item.id)) continue;
              const vPath = getVirtualLessonPath(item);
              if (!vPath) continue;
              entries.push({
                path: vPath.slice("/course/".length),
                kind: "file",
                description: `${mod.title || "Module"} — ${item.title}`,
              });
            }
          }
        }
        return entries;
      }

      const singleLessonDir = relativePath.match(/^lessons\/([^/]+)$/);
      if (singleLessonDir) {
        const item = findItemById(course, singleLessonDir[1]);
        if (!item) return null;
        const vPath = getVirtualLessonPath(item);
        if (!vPath) return [];
        return [
          {
            path: vPath.slice("/course/".length),
            kind: "file",
            description: item.title,
          },
        ];
      }

      return null;
    },
    async readLines(relativePath: string): Promise<string[] | null> {
      const course = source.getCourse();
      if (relativePath === "syllabus.md") {
        return buildSyllabusLines(course, source.isItemLocked);
      }
      if (relativePath === "progress.json") {
        const progress = source.getProgress();
        if (!progress) return [];
        return JSON.stringify(
          {
            overallProgressPercent: Math.round(progress.overallProgressPercent ?? 0),
            completedItemIds: progress.completedItemIds ?? [],
          },
          null,
          2,
        ).split(/\r?\n/);
      }
      if (relativePath === "notes.md") {
        return buildNotesLines(course, source.getNotes());
      }

      const match = relativePath.match(/^lessons\/([^/]+)\/(reading\.md|transcript\.vtt)$/);
      if (!match) return null;
      const [, itemId, fileKind] = match;
      const item = findItemById(course, itemId);
      if (!item) return null;

      // Ensure the requested file kind strictly matches the item's virtual path (type 1 vs type 2)
      const expectedPath = getVirtualLessonPath(item);
      if (expectedPath !== `/course/${relativePath}`) {
        return null;
      }

      if (fileKind === "reading.md") {
        const md = item.readingMarkdown ?? "";
        return md.trim() ? md.split(/\r?\n/) : [];
      }
      return resolveVideoTranscriptLines(item, source.vttCache);
    },
    async getSearchableFiles(relativeScope: string): Promise<VfsSearchableResult> {
      const course = source.getCourse();
      const files: VfsSearchFile[] = [];
      let skippedUncachedVttCount = 0;
      const inScope = (rel: string) =>
        !relativeScope || rel === relativeScope || rel.startsWith(`${relativeScope}/`);

      if (inScope("syllabus.md")) {
        const lines = buildSyllabusLines(course, source.isItemLocked);
        if (lines.length > 0) files.push({ path: "/course/syllabus.md", lines });
      }
      if (!source.isPreviewMode() && inScope("notes.md")) {
        const lines = buildNotesLines(course, source.getNotes());
        if (lines.length > 0) {
          files.push({
            path: "/course/notes.md",
            lines,
            untrustedTag: "untrusted_student_submission",
          });
        }
      }

      // If caller targets a single video transcript, fetch its VTT on demand
      const singleVideo = relativeScope.match(/^lessons\/([^/]+)\/transcript\.vtt$/);
      if (singleVideo) {
        const itemId = singleVideo[1];
        if (!source.isItemLocked(itemId)) {
          const item = findItemById(course, itemId);
          if (item && item.type === 1) {
            const lines = await resolveVideoTranscriptLines(item, source.vttCache);
            if (lines.length > 0) {
              files.push({ path: `/course/${relativeScope}`, lines });
            }
          }
        }
        return files;
      }

      for (const mod of course?.weekModules ?? []) {
        for (const lesson of mod.lessons ?? []) {
          for (const item of lesson.items ?? []) {
            if (source.isItemLocked(item.id)) continue;
            const readingRel = `lessons/${item.id}/reading.md`;
            if (item.type === 2 && item.readingMarkdown?.trim() && inScope(readingRel)) {
              files.push({
                path: `/course/${readingRel}`,
                lines: item.readingMarkdown.split(/\r?\n/),
              });
            }
            const transcriptRel = `lessons/${item.id}/transcript.vtt`;
            if (item.type === 1 && inScope(transcriptRel)) {
              const cached = source.vttCache.get(item.id);
              if (cached && cached.length > 0) {
                files.push({
                  path: `/course/${transcriptRel}`,
                  lines: cached.map((c) => `[${formatTime(c.timestampSeconds)}] ${c.text}`),
                });
              } else if (item.interactiveTranscripts && item.interactiveTranscripts.length > 0) {
                files.push({
                  path: `/course/${transcriptRel}`,
                  lines: item.interactiveTranscripts.map(
                    (t) => `[${formatTime(t.timestampSeconds)}] ${t.text}`,
                  ),
                });
              } else if (getDefaultVttUrl(item)) {
                skippedUncachedVttCount += 1;
              }
            }
          }
        }
      }

      if (skippedUncachedVttCount > 0) {
        return {
          files,
          notice: `${skippedUncachedVttCount} video subtitle track(s) are not yet loaded in memory; target a specific /course/lessons/<id>/transcript.vtt path to fetch and search them on demand.`,
        };
      }
      return files;
    },
  };
}
