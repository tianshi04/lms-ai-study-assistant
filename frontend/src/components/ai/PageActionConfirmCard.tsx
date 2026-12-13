"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, ShieldCheck, X } from "lucide-react";
import { ToolCallStatus } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { executePageAction, lookupPageAction } from "@/lib/ai_page_actions";

export const requestPageActionSchema = z.object({
  actionId: z
    .string()
    .describe("Mã hành động (id) lấy từ danh sách availableActions của readCurrentScreen"),
  label: z
    .string()
    .optional()
    .describe("Tên hiển thị ngắn gọn của hành động để người dùng dễ xác nhận"),
  reason: z.string().describe("Lý do ngắn gọn vì sao Trợ lý AI đề xuất thực hiện hành động này"),
  value: z
    .string()
    .optional()
    .describe("Giá trị tham số truyền vào hành động (nếu action có paramsHint)"),
});

export type RequestPageActionArgs = z.infer<typeof requestPageActionSchema>;

export interface RequestPageActionResult {
  approved: boolean;
  ok: boolean;
  actionId: string;
  label?: string;
  message: string;
}

function parseResult(raw: string | undefined): RequestPageActionResult | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as RequestPageActionResult;
    }
  } catch {
    return null;
  }
  return null;
}

export function PageActionConfirmCard({
  args,
  status,
  result,
  respond,
}: {
  args?: Partial<RequestPageActionArgs>;
  status: ToolCallStatus;
  result?: string;
  respond?: (value: RequestPageActionResult) => Promise<void>;
}) {
  const [isExecuting, setIsExecuting] = useState(false);

  const actionId = args?.actionId?.trim() ?? "";
  const resolvedMeta = actionId ? lookupPageAction(actionId) : null;
  const displayLabel = resolvedMeta?.label || args?.label || actionId || "Hành động trên trang";

  if (status === ToolCallStatus.InProgress) {
    return (
      <Surface
        variant="low"
        shape="xl"
        border="default"
        padding="sm"
        className="my-1.5 space-y-2 w-full"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant">
          <ShieldCheck className="size-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>Đang chuẩn bị yêu cầu xác nhận…</span>
        </div>
        <Skeleton className="h-4 w-3/4" />
      </Surface>
    );
  }

  if (status === ToolCallStatus.Complete) {
    const parsed = parseResult(result);
    const isRejected = parsed && !parsed.approved;
    const isFailed = parsed && parsed.approved && !parsed.ok;

    return (
      <Surface
        variant="low"
        shape="xl"
        border="default"
        padding="sm"
        className="my-1.5 flex items-center gap-2 w-full"
      >
        {isRejected ? (
          <X className="size-4 text-on-surface-variant shrink-0" aria-hidden="true" />
        ) : isFailed ? (
          <AlertCircle className="size-4 text-destructive shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="size-4 text-success shrink-0" aria-hidden="true" />
        )}
        <span className="text-xs leading-snug text-on-surface font-medium">
          {parsed?.message || `Đã xử lý hành động: ${displayLabel}.`}
        </span>
      </Surface>
    );
  }

  const handleConfirm = async () => {
    if (!respond || isExecuting) return;
    setIsExecuting(true);
    try {
      const execResult = await executePageAction(actionId, args?.value, {
        expectedPolicy: "confirm",
      });
      await respond({
        approved: true,
        ok: execResult.ok,
        actionId,
        label: execResult.label ?? displayLabel,
        message: execResult.message,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const handleCancel = async () => {
    if (!respond || isExecuting) return;
    setIsExecuting(true);
    try {
      await respond({
        approved: false,
        ok: false,
        actionId,
        label: displayLabel,
        message: `Người dùng đã hủy hành động: ${displayLabel}.`,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <Surface
      variant="low"
      shape="xl"
      border="default"
      padding="sm"
      className="my-1.5 space-y-2.5 w-full"
    >
      <div className="flex items-start gap-2">
        <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-semibold text-on-surface leading-snug">
            Xác nhận thao tác: {displayLabel}
          </p>
          {args?.reason && (
            <p className="text-xs text-on-surface-variant leading-relaxed">{args.reason}</p>
          )}
          {args?.value && (
            <p className="text-xs text-on-surface-variant">
              Giá trị: <span className="font-medium text-on-surface">{args.value}</span>
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          variant="text"
          size="xs"
          disabled={isExecuting || !respond}
          onClick={handleCancel}
        >
          Hủy
        </Button>
        <Button
          type="button"
          variant="filled"
          size="xs"
          disabled={isExecuting || !respond || !actionId}
          onClick={handleConfirm}
        >
          {isExecuting ? "Đang thực hiện…" : "Xác nhận"}
        </Button>
      </div>
    </Surface>
  );
}
