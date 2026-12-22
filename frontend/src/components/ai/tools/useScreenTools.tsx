"use client";

import { AlertCircle, CheckCircle2, Zap } from "lucide-react";
import { ToolCallStatus, useFrontendTool, useHumanInTheLoop } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { executePageAction, type ExecutePageActionResult } from "@/lib/ai_page_actions";
import {
  PageActionConfirmCard,
  requestPageActionSchema,
} from "@/components/ai/PageActionConfirmCard";

const runSafePageActionSchema = z.object({
  actionId: z
    .string()
    .describe("Action id with policy='auto' from availableActions in `/live/screen.md`"),
  value: z
    .string()
    .optional()
    .describe("Optional parameter value matching the action's paramsHint"),
});

const UI_SETTLE_MS = 400;

function parseExecuteResult(raw: string | undefined): ExecutePageActionResult | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as ExecutePageActionResult;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Registers the 2 page-action execution tools (live screen reading is handled via VFS `/live/screen.md`):
 * 1. `runSafePageAction`: immediate execution for `policy: "auto"` page actions only.
 * 2. `requestPageAction`: HITL approval card for `policy: "confirm"` page actions.
 */
export function useScreenTools({ agentId }: { agentId?: string } = {}) {
  useFrontendTool(
    {
      agentId,
      name: "runSafePageAction",
      description:
        "Execute a safe UI action (`policy='auto'`) on the active page (search, filter, sort, reset filters, switch tab, open drawer, export CSV). Always read `/live/screen.md` via `read_file` first to get valid `actionId`s.",
      parameters: runSafePageActionSchema,
      followUp: true,
      handler: async ({ actionId, value }) => {
        const res = await executePageAction(actionId, value, { expectedPolicy: "auto" });
        // Let a dialog or drawer mount, or the next screen read would miss it.
        await new Promise((resolve) => setTimeout(resolve, UI_SETTLE_MS));
        return JSON.stringify({
          ...res,
          ...(res.ok
            ? {
                screenHint:
                  "UI updated. Re-read /live/screen.md if you need the refreshed screen state.",
              }
            : {}),
        });
      },
      render: ({ args, status, result }) => {
        if (status !== ToolCallStatus.Complete) {
          return (
            <Surface
              variant="low"
              shape="xl"
              border="default"
              padding="sm"
              className="my-1 inline-flex items-center gap-2"
            >
              <Zap className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="text-xs text-muted-foreground">
                Đang thực hiện thao tác trên trang…
              </span>
            </Surface>
          );
        }

        const parsed = parseExecuteResult(result);
        const isOk = parsed?.ok ?? true;
        return (
          <Surface
            variant="low"
            shape="xl"
            border="default"
            padding="sm"
            className="my-1 inline-flex items-center gap-2"
          >
            {isOk ? (
              <CheckCircle2 className="size-3.5 text-success shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-3.5 text-destructive shrink-0" aria-hidden="true" />
            )}
            <span className="text-xs text-foreground font-medium">
              {parsed?.message || `Đã thực hiện: ${args?.actionId ?? ""}`}
            </span>
          </Surface>
        );
      },
    },
    [agentId],
  );

  useHumanInTheLoop(
    {
      agentId,
      name: "requestPageAction",
      description:
        "Show a human-in-the-loop confirmation card for a state-changing page action (`policy='confirm'`) with editable fields/items before executing. Always get `actionId` from `availableActions` in `/live/screen.md`.",
      parameters: requestPageActionSchema,
      render: ({ args, status, result, respond }) => (
        <PageActionConfirmCard
          agentId={agentId}
          args={args}
          status={status}
          result={result}
          respond={respond}
        />
      ),
    },
    [agentId],
  );
}
