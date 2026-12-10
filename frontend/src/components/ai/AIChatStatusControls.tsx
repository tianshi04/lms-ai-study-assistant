"use client";

import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import { getMessageText } from "@/components/ai/utils";

type AgentMessageLike = {
  role: string;
  content?: unknown;
  toolCalls?: unknown[];
};

/**
 * Returns true while the agent is actively waiting/thinking before emitting text or tool UI.
 */
export function isAgentThinking(
  messages: readonly AgentMessageLike[],
  isRunning: boolean,
): boolean {
  if (!isRunning) return false;
  if (messages.length === 0) return true;

  const lastMsg = messages[messages.length - 1];
  const role = String(lastMsg.role);

  if (role === "user" || role === "tool" || role === "reasoning") return true;
  if (role === "activity") return false;
  if (role === "assistant") {
    const hasTools = Array.isArray(lastMsg.toolCalls) && lastMsg.toolCalls.length > 0;
    if (hasTools) return false;
    return getMessageText(lastMsg.content).trim().length === 0;
  }

  return false;
}

export function AIThinkingIndicator({ visible }: { visible: boolean }) {
  return (
    <output
      aria-live="polite"
      data-open={visible ? "true" : "false"}
      className="ai-smooth-collapse w-full"
    >
      <div className="py-0.5">
        {visible && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            <span className="ai-text-shimmer">Đang suy nghĩ</span>
            <Spinner variant="dots" size={16} className="text-primary translate-y-[1px]" />
          </span>
        )}
      </div>
    </output>
  );
}

export function AIStopButton({ onClick }: { onClick: () => void }) {
  return (
    <IconButton
      type="button"
      variant="filled"
      size="xs"
      onClick={onClick}
      className="w-8 h-8 rounded-full shrink-0 bg-primary text-primary-foreground hover:bg-primary-hover shadow-xs cursor-pointer active:scale-[0.98] disabled:active:scale-100"
      title="Dừng phản hồi"
      aria-label="Dừng phản hồi"
    >
      <span className="w-2.5 h-2.5 rounded-[2.5px] bg-current" aria-hidden="true" />
    </IconButton>
  );
}
