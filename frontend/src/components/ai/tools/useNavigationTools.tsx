"use client";

import { useEffect, useRef } from "react";
import { useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";

export type NavigationValidationResult =
  | { allowed: true; safePath: string }
  | { allowed: false; reason: string };

const NAVIGATION_TIMEOUT_MS = 10_000;
const NAVIGATION_POLL_MS = 100;
const PAGE_SETTLE_MS = 800;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once the new route is mounted, so the next screen read is not the old page. */
async function waitForPath(safePath: string): Promise<boolean> {
  const { pathname } = new URL(safePath, window.location.origin);
  const deadline = Date.now() + NAVIGATION_TIMEOUT_MS;
  while (window.location.pathname !== pathname) {
    if (Date.now() > deadline) return false;
    await wait(NAVIGATION_POLL_MS);
  }
  await wait(PAGE_SETTLE_MS);
  return true;
}

/**
 * Registers the domain-agnostic client-side `navigateTo` tool with
 * caller-supplied path & permission validation.
 */
export function useNavigationTools({
  agentId,
  onNavigate,
  validateNavigationPath,
}: {
  agentId?: string;
  onNavigate: (path: string) => void;
  validateNavigationPath: (path: string) => NavigationValidationResult;
}) {
  const onNavigateRef = useRef(onNavigate);
  const validateRef = useRef(validateNavigationPath);

  useEffect(() => {
    onNavigateRef.current = onNavigate;
    validateRef.current = validateNavigationPath;
  }, [onNavigate, validateNavigationPath]);

  useFrontendTool(
    {
      agentId,
      name: "navigateTo",
      description:
        "Chuyển hướng người dùng trực tiếp đến một đường dẫn tương đối hợp lệ và đúng quyền hạn.",
      parameters: z.object({
        path: z.string().describe("Đường dẫn tương đối hợp lệ cần mở (ví dụ: '/courses')"),
      }),
      handler: async ({ path }: { path: string }) => {
        const verdict = validateRef.current(path);
        if (!verdict.allowed) {
          return {
            success: false,
            message: verdict.reason,
            path,
          };
        }
        onNavigateRef.current(verdict.safePath);
        const arrived = await waitForPath(verdict.safePath);
        return {
          success: true,
          message: arrived
            ? `Đã chuyển hướng thành công đến ${verdict.safePath}`
            : `Trang hiện tại là ${window.location.pathname} (có thể đã được chuyển hướng hoặc còn đang tải).`,
          path: arrived ? verdict.safePath : window.location.pathname,
        };
      },
    },
    [agentId],
  );
}
