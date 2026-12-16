"use client";

import { useEffect, useRef } from "react";
import { useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";

export type NavigationValidationResult =
  | { allowed: true; safePath: string }
  | { allowed: false; reason: string };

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
        return {
          success: true,
          message: `Đã chuyển hướng thành công đến ${verdict.safePath}`,
          path: verdict.safePath,
        };
      },
    },
    [agentId],
  );
}
