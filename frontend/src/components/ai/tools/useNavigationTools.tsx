"use client";

import { useCallback, useEffect, useRef } from "react";
import { useComponent, useFrontendTool } from "@copilotkit/react-core/v2";
import { z } from "zod";
import {
  NavigationActionCards,
  navigationActionCardsSchema,
  type NavigationActionCardsInput,
} from "@/components/ai/NavigationActionCards";

export type NavigationValidationResult =
  | { allowed: true; safePath: string }
  | { allowed: false; reason: string };

/**
 * Registers domain-agnostic client-side Navigation Tools:
 * 1. `showNavigationCards` (`useComponent`, `followUp: false`): inline shortcut cards.
 * 2. `navigateTo` (`useFrontendTool`): validated client-side route navigation.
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

  const isAllowedPath = useCallback((path: string) => validateRef.current(path).allowed, []);

  const handleNavigate = useCallback((path: string) => {
    onNavigateRef.current(path);
  }, []);

  const renderNavigationCards = useCallback(
    (props: Partial<NavigationActionCardsInput>) => (
      <NavigationActionCards
        heading={props.heading}
        items={props.items}
        onNavigate={handleNavigate}
        isAllowedPath={isAllowedPath}
      />
    ),
    [handleNavigate, isAllowedPath],
  );

  useComponent(
    {
      agentId,
      name: "showNavigationCards",
      description:
        "Hiển thị danh sách thẻ lối tắt điều hướng trực quan (icon, mô tả ngắn, badge, nút mở trang) ngay trong khung chat khi hướng dẫn người dùng tìm chức năng hoặc chọn giữa nhiều trang.",
      parameters: navigationActionCardsSchema,
      followUp: false,
      render: renderNavigationCards,
    },
    [agentId],
  );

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
