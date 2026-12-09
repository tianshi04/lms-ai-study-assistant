"use client";

import { useCallback } from "react";
import { useComponent, useFrontendTool, useHumanInTheLoop } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { AskUserCard, askUserSchema } from "@/components/ai/AskUserCard";
import {
  NavigationActionCards,
  navigationActionCardsSchema,
  type NavigationActionCardsInput,
} from "@/components/ai/NavigationActionCards";

export type NavigationValidationResult =
  | { allowed: true; safePath: string }
  | { allowed: false; reason: string };

/**
 * Registers domain-agnostic General Interaction Tools for any CopilotKit v2 chat:
 * 1. `askUser` (HITL): pause & collect structured user choices / confirmations.
 * 2. `showNavigationCards` (Component): render clickable shortcut cards inline.
 * 3. `navigateTo` (Frontend Tool): perform validated client-side route navigation.
 */
export function useGeneralInteractionTools({
  onNavigate,
  validateNavigationPath,
}: {
  onNavigate: (path: string) => void;
  validateNavigationPath: (path: string) => NavigationValidationResult;
}) {
  const isAllowedPath = useCallback(
    (path: string) => validateNavigationPath(path).allowed,
    [validateNavigationPath],
  );

  // 1. Generic HITL choice / confirmation prompt
  useHumanInTheLoop({
    name: "askUser",
    description:
      "Tạm dừng để hiển thị thẻ hỏi lựa chọn hoặc xác nhận trực quan ngay trong khung chat (1-3 nhóm chip đơn/đa lựa chọn) khi cần làm rõ nhu cầu người dùng hoặc xác nhận hành động trước khi thực hiện tiếp.",
    parameters: askUserSchema,
    render: ({ args, status, result, respond }) => (
      <AskUserCard args={args} status={status} result={result} respond={respond} />
    ),
  });

  // 2. Generic navigation shortcut cards
  const renderNavigationCards = useCallback(
    (props: Partial<NavigationActionCardsInput>) => (
      <NavigationActionCards
        heading={props.heading}
        items={props.items}
        onNavigate={onNavigate}
        isAllowedPath={isAllowedPath}
      />
    ),
    [onNavigate, isAllowedPath],
  );

  useComponent(
    {
      name: "showNavigationCards",
      description:
        "Hiển thị danh sách thẻ lối tắt điều hướng trực quan (icon, mô tả ngắn, badge, nút mở trang) ngay trong khung chat khi hướng dẫn người dùng tìm chức năng hoặc chọn giữa nhiều trang.",
      parameters: navigationActionCardsSchema,
      render: renderNavigationCards,
    },
    [renderNavigationCards],
  );

  // 3. Generic validated client-side navigation
  useFrontendTool(
    {
      name: "navigateTo",
      description:
        "Chuyển hướng người dùng trực tiếp đến một đường dẫn tương đối hợp lệ và đúng quyền hạn.",
      parameters: z.object({
        path: z.string().describe("Đường dẫn tương đối hợp lệ cần mở (ví dụ: '/courses')"),
      }),
      handler: async ({ path }: { path: string }) => {
        const verdict = validateNavigationPath(path);
        if (!verdict.allowed) {
          return {
            success: false,
            message: verdict.reason,
            path,
          };
        }
        onNavigate(verdict.safePath);
        return {
          success: true,
          message: `Đã chuyển hướng thành công đến ${verdict.safePath}`,
          path: verdict.safePath,
        };
      },
    },
    [onNavigate, validateNavigationPath],
  );
}
