"use client";

import { captureCurrentScreenSnapshot } from "@/lib/ai_screen_snapshot";
import type { VfsEntry, VfsMountProvider, VfsSearchFile } from "../types";

function formatScreenSnapshotLines(): string[] {
  const snapshot = captureCurrentScreenSnapshot();
  return JSON.stringify(snapshot, null, 2).split(/\r?\n/);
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
