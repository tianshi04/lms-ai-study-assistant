"use client";

import type { VfsGrepResult, VfsListResult, VfsMountProvider, VfsReadResult } from "./types";

/**
 * Industry-standard Dual-Cap limits (Codex CLI 10 KiB + Claude Code per-line cap)
 * aligned with `context_middleware.ts` (Layer 1 compaction at 32,000 chars).
 */
export const VFS_READ_MAX_LINES = 200;
export const VFS_READ_MAX_CHARS = 10_000;
export const VFS_READ_MAX_CHARS_PER_LINE = 1_500;
export const VFS_GREP_MAX_MATCHES = 25;
export const VFS_GREP_MAX_CHARS_PER_MATCH = 250;
const VFS_MAX_PATTERN_LENGTH = 200;
const VFS_GREP_TIME_BUDGET_MS = 150;

/**
 * Known restricted root namespaces. If an unmounted restricted root is requested,
 * the router returns explicit `PERMISSION_DENIED` instead of vague `FILE_NOT_FOUND`.
 */
const RESTRICTED_ROOT_HINTS: Record<string, string> = {
  "/studio": "Current user does not have Instructor/Studio access.",
  "/org": "Current user does not have Organization/Partner access.",
  "/admin": "Current user does not have Admin access.",
  "/course": "No active course player session is open. Navigate to /learn/[courseId] first.",
};

/** Detects obvious nested-quantifier ReDoS patterns (e.g. `(a+)+`, `([a-z]*)*`). */
const NESTED_QUANTIFIER_RE = /\([^()]*[+*][^()]*\)\s*[+*{]|\([^()]*\{[^}]+\}[^()]*\)\s*[+*{]/;

export function foldVietnameseAccents(input: string): string {
  return (input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

function normalizeVirtualPath(rawPath: string | undefined): string | null {
  const raw = (rawPath ?? "/").trim().replace(/\\/g, "/");
  if (!raw || raw.includes("..")) return null;
  if (!raw.startsWith("/")) return null;
  const collapsed = raw.replace(/\/+/g, "/");
  return collapsed.length > 1 ? collapsed.replace(/\/$/, "") : "/";
}

function clipSingleLine(line: string, maxChars: number): string {
  if (line.length <= maxChars) return line;
  return `${line.slice(0, maxChars)}… [line truncated]`;
}

function escapeLiteralRegex(pattern: string): RegExp {
  return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

function compileSafeRegex(pattern: string): RegExp {
  if (NESTED_QUANTIFIER_RE.test(pattern)) {
    return escapeLiteralRegex(pattern);
  }
  try {
    return new RegExp(pattern, "i");
  } catch {
    return escapeLiteralRegex(pattern);
  }
}

function wrapUntrustedContent(text: string, tag: string, multiline: boolean): string {
  const safeTag = tag.replace(/[^a-z0-9_]/gi, "");
  if (!safeTag) return text;
  const stripTagRe = new RegExp(`</?${safeTag}[^>]*>`, "gi");
  const sanitized = text.replace(stripTagRe, "");
  return multiline
    ? `<${safeTag}>\n${sanitized}\n</${safeTag}>`
    : `<${safeTag}>${sanitized}</${safeTag}>`;
}

function buildMatchSnippet(
  original: string,
  matchTarget: string,
  re: RegExp,
  maxChars: number,
): string {
  if (original.length <= maxChars) return original;
  const m = re.exec(matchTarget);
  if (!m || m.index === undefined) {
    return `${original.slice(0, maxChars)}…`;
  }
  // Map match index proportionally when accent-folded target length differs slightly from original
  const ratio = matchTarget.length > 0 ? original.length / matchTarget.length : 1;
  const approxIdx = Math.round(m.index * ratio);
  const half = Math.floor(maxChars / 2);
  const start = Math.max(0, approxIdx - half);
  const end = Math.min(original.length, start + maxChars);
  return `${start > 0 ? "…" : ""}${original.slice(start, end)}${end < original.length ? "…" : ""}`;
}

const TIER_LABELS: Record<"live" | "session" | "remote", string> = {
  live: "[ON-SCREEN LIVE — changes after clicks/navigation; re-read after UI actions]",
  session: "[ACTIVE COURSE & POLICIES — current course materials & LMS policies]",
  remote: "[OFF-SCREEN DATA — outside current screen; fetched on demand]",
};

/**
 * Unified Composite Mount-Provider Virtual Filesystem Router.
 * Enforces capability-based mounts, explicit PERMISSION_DENIED on restricted roots,
 * Dual-Cap pagination, Two-Pass Vietnamese regex fallback (with ReDoS guard),
 * and sanitized untrusted content wrapping.
 */
export class VfsRouter {
  private readonly providers: VfsMountProvider[];

  constructor(providers: VfsMountProvider[]) {
    this.providers = [...providers].sort((a, b) => b.mountPoint.length - a.mountPoint.length);
  }

  getMountedRootsSummary(): string {
    const order: Array<"live" | "session" | "remote"> = ["live", "session", "remote"];
    const sections: string[] = [];
    for (const tier of order) {
      const group = this.providers
        .filter((p) => p.tier === tier)
        .sort((a, b) => a.mountPoint.localeCompare(b.mountPoint));
      if (group.length === 0) continue;
      sections.push(
        `${TIER_LABELS[tier]}\n${group.map((p) => `- ${p.mountPoint}: ${p.description}`).join("\n")}`,
      );
    }
    return sections.join("\n\n");
  }

  private resolveMount(
    absPath: string,
  ): { provider: VfsMountProvider; relativePath: string } | null {
    for (const provider of this.providers) {
      if (absPath === provider.mountPoint) {
        return { provider, relativePath: "" };
      }
      if (absPath.startsWith(`${provider.mountPoint}/`)) {
        return { provider, relativePath: absPath.slice(provider.mountPoint.length + 1) };
      }
    }
    return null;
  }

  private checkRestrictedUnmounted(absPath: string): string | null {
    for (const [root, hint] of Object.entries(RESTRICTED_ROOT_HINTS)) {
      if (absPath === root || absPath.startsWith(`${root}/`)) {
        return hint;
      }
    }
    return null;
  }

  async listDir(rawPath?: string): Promise<VfsListResult> {
    const path = normalizeVirtualPath(rawPath ?? "/");
    if (!path) {
      return {
        ok: false,
        errorCode: "INVALID_PATH",
        recoverable: true,
        hint: "Path must start with `/` and must not contain `..`.",
      };
    }

    if (path === "/") {
      return {
        ok: true,
        path: "/",
        entries: this.providers
          .slice()
          .sort((a, b) => a.mountPoint.localeCompare(b.mountPoint))
          .map((p) => ({
            path: p.mountPoint,
            kind: "dir" as const,
            description: p.description,
          })),
      };
    }

    const resolved = this.resolveMount(path);
    if (!resolved) {
      const deniedHint = this.checkRestrictedUnmounted(path);
      if (deniedHint) {
        return { ok: false, errorCode: "PERMISSION_DENIED", recoverable: false, hint: deniedHint };
      }
      return {
        ok: false,
        errorCode: "FILE_NOT_FOUND",
        recoverable: true,
        hint: `Directory "${path}" not found. Call list_dir("/") to see mounted roots.`,
      };
    }

    if (resolved.provider.checkAccess) {
      const check = resolved.provider.checkAccess(resolved.relativePath);
      if (!check.allowed) {
        return {
          ok: false,
          errorCode: "PERMISSION_DENIED",
          recoverable: false,
          hint: check.reason,
        };
      }
    }

    const entries = await resolved.provider.listEntries(resolved.relativePath);
    if (entries === null) {
      return {
        ok: false,
        errorCode: "FILE_NOT_FOUND",
        recoverable: true,
        hint: `"${path}" is not a directory or does not exist. Use read_file("${path}") if it is a file, or list_dir("${resolved.provider.mountPoint}").`,
      };
    }

    return {
      ok: true,
      path,
      entries: entries.map((e) => ({
        path: `${resolved.provider.mountPoint}/${e.path}`.replace(/\/+/g, "/"),
        kind: e.kind,
        ...(e.description ? { description: e.description } : {}),
      })),
    };
  }

  async readFile(
    rawPath: string,
    startLineInput?: number,
    endLineInput?: number,
  ): Promise<VfsReadResult> {
    const path = normalizeVirtualPath(rawPath);
    if (!path || path === "/") {
      return {
        ok: false,
        errorCode: "INVALID_PATH",
        recoverable: true,
        hint: 'Provide a virtual file path starting with `/` (call list_dir("/") to discover available files).',
      };
    }

    const resolved = this.resolveMount(path);
    if (!resolved) {
      const deniedHint = this.checkRestrictedUnmounted(path);
      if (deniedHint) {
        return { ok: false, errorCode: "PERMISSION_DENIED", recoverable: false, hint: deniedHint };
      }
      return {
        ok: false,
        errorCode: "FILE_NOT_FOUND",
        recoverable: true,
        hint: `File "${path}" not found. Call list_dir("/") to see available virtual roots.`,
      };
    }

    if (resolved.provider.checkAccess) {
      const check = resolved.provider.checkAccess(resolved.relativePath);
      if (!check.allowed) {
        return {
          ok: false,
          errorCode: "PERMISSION_DENIED",
          recoverable: false,
          hint: check.reason,
        };
      }
    }

    const lines = await resolved.provider.readLines(resolved.relativePath);
    if (lines === null) {
      return {
        ok: false,
        errorCode: "FILE_NOT_FOUND",
        recoverable: true,
        hint: `File "${path}" does not exist. Call list_dir("${resolved.provider.mountPoint}") to inspect valid files.`,
      };
    }

    if (lines.length === 0) {
      return {
        ok: false,
        errorCode: "EMPTY_CONTENT",
        recoverable: true,
        hint: `Resource "${path}" currently has no content.`,
      };
    }

    const parsedStart = Number(startLineInput);
    const start = Number.isFinite(parsedStart) ? Math.max(1, Math.floor(parsedStart)) : 1;
    if (start > lines.length) {
      return {
        ok: false,
        errorCode: "INVALID_PATH",
        recoverable: true,
        hint: `File "${path}" has only ${lines.length} lines (requested start_line=${start}).`,
      };
    }

    const parsedEnd = endLineInput !== undefined ? Number(endLineInput) : Number.NaN;
    const requestedEnd = Number.isFinite(parsedEnd)
      ? Math.min(lines.length, Math.max(start, Math.floor(parsedEnd)))
      : lines.length;
    const maxAllowedEnd = Math.min(requestedEnd, start + VFS_READ_MAX_LINES - 1);

    const outLines: string[] = [];
    let usedChars = 0;
    let actualEnd = start - 1;
    let hitCharCap = false;

    for (let lineNo = start; lineNo <= maxAllowedEnd; lineNo += 1) {
      const formatted = `${lineNo}: ${clipSingleLine(lines[lineNo - 1] ?? "", VFS_READ_MAX_CHARS_PER_LINE)}`;
      const nextChars = usedChars + formatted.length + (outLines.length > 0 ? 1 : 0);
      if (outLines.length > 0 && nextChars > VFS_READ_MAX_CHARS) {
        hitCharCap = true;
        break;
      }
      outLines.push(formatted);
      usedChars = nextChars;
      actualEnd = lineNo;
    }

    const rawBody = outLines.join("\n");
    const tag =
      resolved.provider.getUntrustedTag?.(resolved.relativePath) ?? resolved.provider.untrustedTag;
    const content = tag ? wrapUntrustedContent(rawBody, tag, true) : rawBody;

    const truncated = actualEnd < requestedEnd || hitCharCap || actualEnd < lines.length;
    const nextStartLine = actualEnd < lines.length ? actualEnd + 1 : undefined;
    const notice = nextStartLine
      ? `Showing lines ${start}-${actualEnd} of ${lines.length}. Call read_file(path="${path}", start_line=${nextStartLine}) to read more, or use grep_search.`
      : undefined;

    return {
      ok: true,
      path,
      range: `L${start}-L${actualEnd} / ${lines.length}`,
      totalLines: lines.length,
      truncated,
      ...(nextStartLine ? { nextStartLine } : {}),
      ...(notice ? { notice } : {}),
      content,
    };
  }

  async grepSearch(rawPattern: string, rawScope?: string): Promise<VfsGrepResult> {
    const pattern = (rawPattern || "").trim();
    if (!pattern) {
      return {
        ok: false,
        errorCode: "EMPTY_PATTERN",
        recoverable: true,
        hint: "Provide a non-empty `pattern`.",
      };
    }
    if (pattern.length > VFS_MAX_PATTERN_LENGTH) {
      return {
        ok: false,
        errorCode: "PATTERN_TOO_LONG",
        recoverable: true,
        hint: `Pattern too long (max ${VFS_MAX_PATTERN_LENGTH} chars). Shorten the query.`,
      };
    }

    const scope = normalizeVirtualPath(rawScope ?? "/");
    if (!scope) {
      return {
        ok: false,
        errorCode: "INVALID_PATH",
        recoverable: true,
        hint: "Scope `path` must start with `/` and must not contain `..`.",
      };
    }

    const targetProviders: Array<{ provider: VfsMountProvider; relativeScope: string }> = [];

    if (scope === "/") {
      // Broad root grep scans only local (`live` + `session`) mounts to avoid unnecessary remote RPCs;
      // pass an explicit path like `/me` or `/catalog` to search remote mounts.
      for (const p of this.providers) {
        if (p.tier !== "remote") {
          targetProviders.push({ provider: p, relativeScope: "" });
        }
      }
    } else {
      const resolved = this.resolveMount(scope);
      if (!resolved) {
        const deniedHint = this.checkRestrictedUnmounted(scope);
        if (deniedHint) {
          return {
            ok: false,
            errorCode: "PERMISSION_DENIED",
            recoverable: false,
            hint: deniedHint,
          };
        }
        return {
          ok: false,
          errorCode: "INVALID_PATH",
          recoverable: true,
          hint: `Scope "${scope}" not found. Call list_dir("/") to see valid mounted roots.`,
        };
      }
      if (resolved.provider.checkAccess) {
        const check = resolved.provider.checkAccess(resolved.relativePath);
        if (!check.allowed) {
          return {
            ok: false,
            errorCode: "PERMISSION_DENIED",
            recoverable: false,
            hint: check.reason,
          };
        }
      }
      targetProviders.push({ provider: resolved.provider, relativeScope: resolved.relativePath });
    }

    const filesToScan: Array<{ path: string; lines: string[]; untrustedTag?: string }> = [];
    const providerNotices: string[] = [];
    for (const { provider, relativeScope } of targetProviders) {
      if (!provider.getSearchableFiles) continue;
      const res = await provider.getSearchableFiles(relativeScope);
      const files = Array.isArray(res) ? res : res.files;
      if (!Array.isArray(res) && res.notice) {
        providerNotices.push(res.notice);
      }
      for (const f of files) {
        filesToScan.push({
          path: f.path,
          lines: f.lines,
          untrustedTag: f.untrustedTag ?? provider.untrustedTag,
        });
      }
    }

    const runPass = (re: RegExp, fold: boolean) => {
      const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      const matches: Array<{ path: string; line: number; text: string }> = [];
      let totalMatches = 0;
      let timedOut = false;

      for (const file of filesToScan) {
        for (let i = 0; i < file.lines.length; i += 1) {
          const now = typeof performance !== "undefined" ? performance.now() : Date.now();
          if (now - startedAt > VFS_GREP_TIME_BUDGET_MS) {
            timedOut = true;
            break;
          }
          const original = file.lines[i] ?? "";
          const target = fold ? foldVietnameseAccents(original) : original;
          if (re.test(target)) {
            totalMatches += 1;
            if (matches.length < VFS_GREP_MAX_MATCHES) {
              const snippet = buildMatchSnippet(original, target, re, VFS_GREP_MAX_CHARS_PER_MATCH);
              matches.push({
                path: file.path,
                line: i + 1,
                text: file.untrustedTag
                  ? wrapUntrustedContent(snippet, file.untrustedTag, false)
                  : snippet,
              });
            }
          }
        }
        if (timedOut) break;
      }
      return { matches, totalMatches, timedOut };
    };

    // Pass 1: Exact diacritics (case-insensitive)
    const exactRe = compileSafeRegex(pattern);
    let pass = runPass(exactRe, false);
    let accentFolded = false;

    // Pass 2: Automatic Vietnamese accent-folded fallback ONLY when Pass 1 yields 0 matches
    if (pass.totalMatches === 0 && !pass.timedOut) {
      const foldedPattern = foldVietnameseAccents(pattern);
      const foldedRe = compileSafeRegex(foldedPattern);
      pass = runPass(foldedRe, true);
      if (pass.totalMatches > 0) {
        accentFolded = true;
      }
    }

    const notices: string[] = [...providerNotices];
    if (pass.timedOut) {
      notices.push("Search time budget reached; narrow `path` or simplify `pattern`.");
    }

    return {
      ok: true,
      pattern,
      scope,
      accentFolded,
      totalMatches: pass.totalMatches,
      truncated: pass.totalMatches > VFS_GREP_MAX_MATCHES || pass.timedOut,
      ...(notices.length > 0 ? { notice: notices.join(" ") } : {}),
      matches: pass.matches,
    };
  }
}
