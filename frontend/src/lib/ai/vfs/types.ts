"use client";

export interface VfsEntry {
  /** Path relative to the mount point (e.g. "learning.json", "lessons/item-1/reading.md") */
  path: string;
  kind: "file" | "dir";
  description?: string;
}

export interface VfsSearchFile {
  /** Absolute virtual path (e.g. "/course/lessons/item-1/reading.md") */
  path: string;
  lines: string[];
  /** Optional per-file untrusted XML wrapper tag (overrides mount-level `untrustedTag`) */
  untrustedTag?: string;
}

export type VfsMountTier = "live" | "session" | "remote";

export type VfsSearchableResult = VfsSearchFile[] | { files: VfsSearchFile[]; notice?: string };

export interface VfsMountProvider {
  /** Root mount prefix starting with "/" (e.g. "/live", "/course", "/me", "/catalog") */
  readonly mountPoint: string;
  /**
   * Semantic tier separating on-screen volatile UI from off-screen data:
   * - `live`: ephemeral DOM state on the active screen (never cached, re-read after UI actions)
   * - `session`: in-memory active workspace/course data & policies (0ms local read/search)
   * - `remote`: off-screen lazy ConnectRPC data (skipped during broad `/` grep unless targeted)
   */
  readonly tier: VfsMountTier;
  /** Short 1-line English summary for L0 static system context */
  readonly description: string;
  /** Optional XML tag wrapping all `read_file` content from this mount (e.g. "untrusted_screen_content") */
  readonly untrustedTag?: string;
  /** Optional per-file XML tag resolver (takes precedence over `untrustedTag`) */
  getUntrustedTag?: (relativePath: string) => string | undefined;
  /** Optional custom permission check for subpaths within this mount */
  checkAccess?: (relativePath: string) => { allowed: true } | { allowed: false; reason: string };
  /** Returns directory entries, or `null` if `relativePath` does not exist / is not a directory. */
  listEntries: (relativePath: string) => Promise<VfsEntry[] | null> | VfsEntry[] | null;
  readLines: (relativePath: string) => Promise<string[] | null> | string[] | null;
  getSearchableFiles?: (
    relativeScope: string,
  ) => Promise<VfsSearchableResult> | VfsSearchableResult;
}

export type VfsErrorCode =
  | "INVALID_PATH"
  | "PERMISSION_DENIED"
  | "FILE_NOT_FOUND"
  | "EMPTY_CONTENT"
  | "EMPTY_PATTERN"
  | "PATTERN_TOO_LONG";

export type VfsListResult =
  | {
      ok: true;
      path: string;
      entries: Array<{ path: string; kind: "file" | "dir"; description?: string }>;
    }
  | {
      ok: false;
      errorCode: VfsErrorCode;
      recoverable: boolean;
      hint: string;
    };

export type VfsReadResult =
  | {
      ok: true;
      path: string;
      range: string;
      totalLines: number;
      truncated: boolean;
      nextStartLine?: number;
      notice?: string;
      content: string;
    }
  | {
      ok: false;
      errorCode: VfsErrorCode;
      recoverable: boolean;
      hint: string;
    };

export type VfsGrepResult =
  | {
      ok: true;
      pattern: string;
      scope: string;
      accentFolded: boolean;
      totalMatches: number;
      truncated: boolean;
      notice?: string;
      matches: Array<{ path: string; line: number; text: string }>;
    }
  | {
      ok: false;
      errorCode: VfsErrorCode;
      recoverable: boolean;
      hint: string;
    };
