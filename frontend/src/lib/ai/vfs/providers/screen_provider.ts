"use client";

import { captureCurrentScreenSnapshot } from "@/lib/ai_screen_snapshot";
import type { VfsEntry, VfsMountProvider, VfsSearchFile } from "../types";

function formatScreenSnapshotLines(): string[] {
  const snapshot = captureCurrentScreenSnapshot();
  const lines = [`path: ${snapshot.path}`, `title: ${snapshot.title}`];
  if (snapshot.blocked) return [...lines, `blocked: ${snapshot.reason ?? ""}`];

  // One entry per line: `read_file` clips long lines, so a single JSON string would lose data.
  lines.push("", "## availableActions");
  if (snapshot.availableActions.length === 0) lines.push("(none)");
  for (const action of snapshot.availableActions) {
    lines.push(`- ${JSON.stringify(action)}`);
  }
  if (snapshot.outline.length > 0) {
    lines.push("", "## pageOutline (real ids)", ...snapshot.outline);
  }
  if (snapshot.uiControls.length > 0) {
    lines.push(
      "",
      "## uiControls (dùng id làm actionId; [auto] → runSafePageAction, [confirm] → requestPageAction)",
      "<untrusted_screen_content>",
      ...snapshot.uiControls.map((line) => line.replace(/<\/?untrusted_[^>]*>/gi, "")),
      "</untrusted_screen_content>",
    );
  }
  lines.push("", "## visibleContent", ...snapshot.content.split(/\r?\n/));
  return lines;
}

/**
 * Mounts `/live` for reading the active browser page's live Semantic DOM snapshot
 * and opt-in `availableActions` (automatically wrapped in `<untrusted_screen_content>`).
 */
export function createScreenMountProvider(): VfsMountProvider {
  return {
    mountPoint: "/live",
    tier: "live",
    description:
      "Live visible DOM content & available UI actions on the current page (`/live/screen.md`)",
    untrustedTag: "untrusted_screen_content",
    listEntries(relativePath: string): VfsEntry[] | null {
      if (relativePath) return null;
      return [
        {
          path: "screen.md",
          kind: "file",
          description: "Live snapshot of visible page content and availableActions",
        },
      ];
    },
    readLines(relativePath: string): string[] | null {
      if (relativePath !== "screen.md") return null;
      return formatScreenSnapshotLines();
    },
    getSearchableFiles(relativeScope: string): VfsSearchFile[] {
      if (relativeScope && relativeScope !== "screen.md") return [];
      return [{ path: "/live/screen.md", lines: formatScreenSnapshotLines() }];
    },
  };
}
