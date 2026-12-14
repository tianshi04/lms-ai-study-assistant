"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Pencil, ShieldCheck, X, Zap } from "lucide-react";
import { ToolCallStatus } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { executePageAction, lookupPageAction } from "@/lib/ai_page_actions";
import {
  getAutoApproveWrites,
  setAutoApproveWrites,
  useAutoApproveWrites,
} from "@/lib/ai_auto_approve_store";

export const pageActionFieldSchema = z.object({
  key: z.string().describe("Khóa trường dữ liệu (ví dụ: 'title', 'content', 'summary')"),
  label: z.string().describe("Nhãn hiển thị tiếng Việt cho người dùng"),
  value: z.string().describe("Giá trị đề xuất ban đầu"),
  editable: z
    .boolean()
    .optional()
    .describe("Cho phép người dùng chỉnh sửa trực tiếp trên thẻ trước khi duyệt (mặc định true)"),
});

export const pageActionPreviewItemSchema = z.object({
  id: z.string().describe("Mã định danh duy nhất của mục"),
  title: z.string().describe("Tiêu đề ngắn gọn của mục"),
  subtitle: z.string().optional().describe("Mô tả phụ 1 dòng (tùy chọn)"),
});

export const requestPageActionSchema = z.object({
  actionId: z
    .string()
    .describe("Mã hành động (id) lấy từ danh sách availableActions của readCurrentScreen"),
  label: z
    .string()
    .optional()
    .describe("Tên hiển thị ngắn gọn của hành động để người dùng dễ xác nhận"),
  reason: z.string().describe("Lý do ngắn gọn vì sao Trợ lý AI đề xuất thực hiện hành động này"),
  riskLevel: z
    .enum(["write", "external", "payment"])
    .optional()
    .describe(
      "Mức độ tác động: 'write' (ghi dữ liệu), 'external' (gửi thông báo/email), 'payment' (thanh toán)",
    ),
  scopeSummary: z
    .string()
    .optional()
    .describe("Tóm tắt phạm vi ảnh hưởng (ví dụ: 'Đăng 1 thông báo tới toàn bộ lớp học')"),
  value: z
    .string()
    .optional()
    .describe("Giá trị tham số đơn giản truyền vào hành động (nếu không dùng fields/items)"),
  fields: z
    .array(pageActionFieldSchema)
    .max(6)
    .optional()
    .describe("Danh sách cặp Nhãn - Giá trị để người dùng xem trước và sửa nhanh trước khi duyệt"),
  items: z
    .array(pageActionPreviewItemSchema)
    .max(15)
    .optional()
    .describe("Danh sách nhiều mục kèm checkbox cho phép người dùng chọn lọc trước khi duyệt"),
});

export type RequestPageActionArgs = z.infer<typeof requestPageActionSchema>;

export interface RequestPageActionResult {
  approved: boolean;
  ok: boolean;
  actionId: string;
  label?: string;
  message: string;
  feedback?: string;
  editedFields?: Record<string, string>;
  selectedIds?: string[];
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

const RISK_META: Record<
  "write" | "external" | "payment",
  { label: string; variant: "outlined" | "warning" | "destructive" }
> = {
  write: { label: "Thay đổi dữ liệu", variant: "outlined" },
  external: { label: "Gửi thông báo", variant: "warning" },
  payment: { label: "Thanh toán", variant: "destructive" },
};

export function PageActionConfirmCard({
  agentId,
  args,
  status,
  result,
  respond,
}: {
  agentId?: string;
  args?: Partial<RequestPageActionArgs>;
  status: ToolCallStatus;
  result?: string;
  respond?: (value: RequestPageActionResult) => Promise<void>;
}) {
  const fields = useMemo(() => args?.fields ?? [], [args?.fields]);
  const items = useMemo(() => args?.items ?? [], [args?.items]);

  const [isExecuting, setIsExecuting] = useState(false);
  const originPathRef = useRef(typeof window !== "undefined" ? window.location.pathname : "");
  const hasAutoTriggeredRef = useRef(false);
  const [isEditing, setIsEditing] = useState(false);
  const [fieldEdits, setFieldEdits] = useState<Record<string, string>>({});
  const [deselectedIds, setDeselectedIds] = useState<Record<string, boolean>>({});
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [rejectFeedback, setRejectFeedback] = useState("");
  const autoApproveWrites = useAutoApproveWrites(agentId);

  const actionId = args?.actionId?.trim() ?? "";
  const resolvedMeta = actionId ? lookupPageAction(actionId) : null;
  const displayLabel = resolvedMeta?.label || args?.label || actionId || "Hành động trên trang";
  const effectiveRiskLevel = args?.riskLevel ?? "write";
  const riskInfo = RISK_META[effectiveRiskLevel];
  const isWriteRisk = effectiveRiskLevel === "write";

  const currentFieldValues = useMemo(() => {
    const map: Record<string, string> = {};
    for (const f of fields) {
      map[f.key] = fieldEdits[f.key] ?? f.value;
    }
    return map;
  }, [fields, fieldEdits]);

  const selectedIds = useMemo(
    () => items.filter((item) => !deselectedIds[item.id]).map((item) => item.id),
    [items, deselectedIds],
  );

  const hasEditableFields = fields.some((f) => f.editable !== false);

  const runConfirmExecution = useCallback(
    async (autoApproved = false) => {
      if (!respond || isExecuting) return;
      setIsExecuting(true);
      try {
        // Stale check before executing in case the user navigated to a different route or course
        const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
        const liveAction = lookupPageAction(actionId);
        if (!liveAction || (originPathRef.current && currentPath !== originPathRef.current)) {
          await respond({
            approved: true,
            ok: false,
            actionId,
            label: displayLabel,
            message:
              "Hành động đã hết hạn vì trang hiện tại đã thay đổi. Vui lòng quay lại trang trước để thực hiện.",
          });
          return;
        }

        const hasStructuredPayload = fields.length > 0 || items.length > 0;
        const finalValue = hasStructuredPayload
          ? JSON.stringify({
              fields: currentFieldValues,
              selectedIds: items.length > 0 ? selectedIds : undefined,
              value: args?.value,
            })
          : args?.value;

        const execResult = await executePageAction(actionId, finalValue, {
          expectedPolicy: "confirm",
        });
        await respond({
          approved: true,
          ok: execResult.ok,
          actionId,
          label: execResult.label ?? displayLabel,
          message:
            autoApproved && execResult.ok
              ? `⚡ Tự động thực thi: ${execResult.message}`
              : execResult.message,
          editedFields: fields.length > 0 ? currentFieldValues : undefined,
          selectedIds: items.length > 0 ? selectedIds : undefined,
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [
      actionId,
      args?.value,
      currentFieldValues,
      displayLabel,
      fields.length,
      isExecuting,
      items.length,
      respond,
      selectedIds,
    ],
  );

  // Auto-execute `write` actions immediately when session auto-approve is active
  // (`external` and `payment` actions always remain strictly HITL-gated).
  useEffect(() => {
    if (
      status !== ToolCallStatus.Executing ||
      !respond ||
      !isWriteRisk ||
      !actionId ||
      hasAutoTriggeredRef.current ||
      !getAutoApproveWrites(agentId)
    ) {
      return;
    }
    hasAutoTriggeredRef.current = true;
    void runConfirmExecution(true);
  }, [actionId, agentId, autoApproveWrites, isWriteRisk, respond, runConfirmExecution, status]);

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

  const handleConfirm = () => {
    void runConfirmExecution(false);
  };

  const handleApproveAndTrustSession = () => {
    setAutoApproveWrites(agentId, true);
    void runConfirmExecution(true);
  };

  const handleCancel = async () => {
    if (!respond || isExecuting) return;
    setIsExecuting(true);
    try {
      const trimmedFeedback = rejectFeedback.trim();
      await respond({
        approved: false,
        ok: false,
        actionId,
        label: displayLabel,
        feedback: trimmedFeedback || undefined,
        message: trimmedFeedback
          ? `Đã hủy "${displayLabel}" với góp ý: ${trimmedFeedback}`
          : `Người dùng đã hủy hành động: ${displayLabel}.`,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const canConfirm =
    !isExecuting &&
    Boolean(respond) &&
    Boolean(actionId) &&
    (items.length === 0 || selectedIds.length > 0);

  return (
    <Surface
      variant="low"
      shape="xl"
      border="default"
      padding="sm"
      className="my-1.5 space-y-3 w-full"
    >
      {/* Header: Intent + Risk Badge + Inline Edit Toggle */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-xs font-semibold text-on-surface leading-snug">{displayLabel}</p>
              <Badge variant={riskInfo.variant} size="sm">
                {riskInfo.label}
              </Badge>
            </div>
            {args?.scopeSummary && (
              <p className="text-xs font-medium text-on-surface-variant">{args.scopeSummary}</p>
            )}
            {args?.reason && (
              <p className="text-xs text-on-surface-variant leading-relaxed">{args.reason}</p>
            )}
          </div>
        </div>
        {hasEditableFields && (
          <Button
            type="button"
            variant="text"
            size="xs"
            onClick={() => setIsEditing((prev) => !prev)}
            leadingIcon={
              isEditing ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Pencil className="size-3.5" aria-hidden="true" />
              )
            }
            className="shrink-0"
          >
            {isEditing ? "Xong" : "Sửa"}
          </Button>
        )}
      </div>

      {/* Simple value fallback */}
      {args?.value && fields.length === 0 && items.length === 0 && (
        <div className="rounded-lg bg-surface-container-lowest border border-outline-variant/40 px-2.5 py-2 text-xs text-on-surface-variant">
          Giá trị: <span className="font-medium text-on-surface">{args.value}</span>
        </div>
      )}

      {/* Structured Key-Value Fields Preview (with optional inline editing) */}
      {fields.length > 0 && (
        <div className="rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-2.5 space-y-2">
          {fields.map((field) => {
            const val = currentFieldValues[field.key] ?? "";
            const canEditField = isEditing && field.editable !== false;
            return (
              <div key={field.key} className="space-y-1">
                <p className="text-xs font-medium text-on-surface-variant">{field.label}</p>
                {canEditField ? (
                  <Input
                    type="text"
                    value={val}
                    aria-label={field.label}
                    onChange={(e) =>
                      setFieldEdits((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                  />
                ) : (
                  <p className="text-xs text-on-surface whitespace-pre-wrap leading-relaxed">
                    {val || "—"}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Structured Checklist Items (Partial Acceptance) */}
      {items.length > 0 && (
        <div className="rounded-lg bg-surface-container-lowest border border-outline-variant/40 p-2.5 space-y-2">
          <div className="flex items-center justify-between text-xs text-on-surface-variant">
            <span className="font-medium">Chọn mục áp dụng</span>
            <span>
              Đã chọn {selectedIds.length}/{items.length}
            </span>
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {items.map((item) => {
              const isChecked = !deselectedIds[item.id];
              return (
                <Checkbox
                  key={item.id}
                  checked={isChecked}
                  onCheckedChange={(checked) =>
                    setDeselectedIds((prev) => ({ ...prev, [item.id]: !checked }))
                  }
                  label={<span className="text-xs font-medium text-on-surface">{item.title}</span>}
                  description={
                    item.subtitle ? (
                      <span className="text-xs text-on-surface-variant">{item.subtitle}</span>
                    ) : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Optional Reject Feedback Input */}
      {showRejectInput && (
        <div className="space-y-1.5">
          <Input
            type="text"
            value={rejectFeedback}
            onChange={(e) => setRejectFeedback(e.target.value)}
            placeholder="Nhập lý do hủy hoặc yêu cầu điều chỉnh (tùy chọn)…"
            aria-label="Lý do hủy hành động"
          />
        </div>
      )}

      {/* Action Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {!showRejectInput ? (
          <Button
            type="button"
            variant="text"
            size="xs"
            disabled={isExecuting || !respond}
            onClick={() => setShowRejectInput(true)}
          >
            Hủy kèm góp ý
          </Button>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="text"
            size="xs"
            disabled={isExecuting || !respond}
            onClick={handleCancel}
          >
            {showRejectInput ? "Gửi hủy" : "Hủy"}
          </Button>
          {isWriteRisk && !autoApproveWrites && (
            <Button
              type="button"
              variant="tonal"
              size="xs"
              disabled={!canConfirm}
              onClick={handleApproveAndTrustSession}
              leadingIcon={<Zap className="size-3.5" aria-hidden="true" />}
              title="Thực thi ngay và tự động duyệt các thao tác ghi (write) khác trong phiên này"
            >
              Tự duyệt phiên này
            </Button>
          )}
          <Button
            type="button"
            variant="filled"
            size="xs"
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            {isExecuting
              ? "Đang thực hiện…"
              : items.length > 0
                ? `Xác nhận (${selectedIds.length})`
                : "Xác nhận"}
          </Button>
        </div>
      </div>
    </Surface>
  );
}
