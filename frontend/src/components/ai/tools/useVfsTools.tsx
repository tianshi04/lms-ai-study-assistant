"use client";

import { useEffect, useRef } from "react";
import { FolderOpen, FileText, Search } from "lucide-react";
import { ToolCallStatus, useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import type { VfsRouter } from "@/lib/ai/vfs/router";

function VfsLoadingPill({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <Surface
      variant="low"
      shape="xl"
      border="default"
      padding="sm"
      className="my-1 inline-flex items-center gap-2"
    >
      {icon}
      <span className="text-xs text-on-surface-variant">{label}</span>
    </Surface>
  );
}

/**
 * Registers the 3 canonical English RL-standard POSIX VFS tools shared across all LMS workspaces:
 * - `list_dir(path?)`: discover mounted virtual roots & files within the user's permission scope.
 * - `read_file(path, start_line?, end_line?)`: read virtual LMS resources with Dual-Cap pagination.
 * - `grep_search(pattern, path?)`: regex search with Two-Pass Vietnamese accent-folded fallback.
 */
export function useVfsTools({ agentId, router }: { agentId?: string; router: VfsRouter }) {
  const routerRef = useRef(router);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useFrontendTool(
    {
      agentId,
      name: "list_dir",
      description:
        "List directories and files in the read-only LMS virtual filesystem (not a real OS). Call with `/` to see mounted roots available to the current user.",
      parameters: z.object({
        path: z
          .string()
          .optional()
          .describe("Virtual directory path starting with `/` (default `/`)."),
      }),
      handler: async ({ path }) => routerRef.current.listDir(path),
      render: ({ status }) => {
        if (status === ToolCallStatus.InProgress) {
          return (
            <VfsLoadingPill
              icon={
                <FolderOpen
                  className="size-3.5 text-primary animate-pulse shrink-0"
                  aria-hidden="true"
                />
              }
              label="Đang xem danh mục tài nguyên…"
            />
          );
        }
        return null;
      },
    },
    [agentId],
  );

  useFrontendTool(
    {
      agentId,
      name: "read_file",
      description:
        "Read a virtual read-only LMS resource under mounted roots: on-screen live UI (`/live/screen.md`), active course (`/course/...`), verified LMS policies (`/guide/policies.md`), or off-screen data (`/me/learning.json`, `/me/certificates.json`, `/catalog/courses.md`). Returns line-numbered text capped at 200 lines / 10,000 chars per call.",
      parameters: z.object({
        path: z.string().describe("Virtual file path starting with `/`."),
        start_line: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("1-indexed start line (default 1)."),
        end_line: z.number().int().min(1).optional().describe("1-indexed inclusive end line."),
      }),
      handler: async ({ path, start_line, end_line }) =>
        routerRef.current.readFile(path, start_line, end_line),
      render: ({ status }) => {
        if (status === ToolCallStatus.InProgress) {
          return (
            <VfsLoadingPill
              icon={
                <FileText
                  className="size-3.5 text-primary animate-pulse shrink-0"
                  aria-hidden="true"
                />
              }
              label="Đang đọc dữ liệu…"
            />
          );
        }
        return null;
      },
    },
    [agentId],
  );

  useFrontendTool(
    {
      agentId,
      name: "grep_search",
      description:
        "Regex search (case-insensitive, with automatic Vietnamese accent-folded fallback on 0 matches) across mounted virtual LMS files (capped at 25 matches). Use `path` to narrow scope (e.g. `/course`, `/catalog`, or a specific file).",
      parameters: z.object({
        pattern: z
          .string()
          .describe("Keyword or regex pattern (e.g. `overfitting|quá khớp`, `Python`)."),
        path: z
          .string()
          .optional()
          .describe("Virtual file or directory scope starting with `/` (default `/`)."),
      }),
      handler: async ({ pattern, path }) => routerRef.current.grepSearch(pattern, path),
      render: ({ status }) => {
        if (status === ToolCallStatus.InProgress) {
          return (
            <VfsLoadingPill
              icon={
                <Search
                  className="size-3.5 text-primary animate-pulse shrink-0"
                  aria-hidden="true"
                />
              }
              label="Đang tìm kiếm thông tin…"
            />
          );
        }
        return null;
      },
    },
    [agentId],
  );
}
