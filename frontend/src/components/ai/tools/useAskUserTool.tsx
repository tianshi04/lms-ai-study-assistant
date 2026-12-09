"use client";

import { useHumanInTheLoop } from "@copilotkit/react-core/v2";
import { AskUserCard, askUserSchema } from "@/components/ai/AskUserCard";

/**
 * Registers the domain-agnostic `askUser` HITL tool.
 * Reusable across any CopilotKit v2 agent (`default`, `learnAgent`, etc.).
 */
export function useAskUserTool({ agentId }: { agentId?: string } = {}) {
  useHumanInTheLoop(
    {
      agentId,
      name: "askUser",
      description:
        "Tạm dừng để hiển thị thẻ hỏi lựa chọn hoặc xác nhận trực quan ngay trong khung chat (1-3 nhóm lựa chọn đơn/đa chọn) khi cần làm rõ nhu cầu người dùng, hỏi dẫn dắt Socratic hoặc xác nhận hành động trước khi thực hiện tiếp.",
      parameters: askUserSchema,
      render: ({ args, status, result, respond }) => (
        <AskUserCard args={args} status={status} result={result} respond={respond} />
      ),
    },
    [agentId],
  );
}
