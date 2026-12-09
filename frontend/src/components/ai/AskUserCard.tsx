"use client";

import { useState } from "react";
import { Check, CheckCircle2, SlidersHorizontal, X } from "lucide-react";
import { ToolCallStatus } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { Chip } from "@/components/ui/Chip";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";

export const askUserGroupSchema = z.object({
  id: z.string().describe("Mã định danh nhóm lựa chọn (ví dụ: 'topic', 'level', 'confirm')"),
  label: z.string().describe("Nhãn hiển thị của nhóm lựa chọn"),
  options: z.array(z.string()).min(2).max(8).describe("Danh sách 2 đến 8 lựa chọn cho người dùng"),
  multiSelect: z
    .boolean()
    .optional()
    .describe("Cho phép chọn nhiều mục trong nhóm này (mặc định false)"),
  required: z
    .boolean()
    .optional()
    .describe("Bắt buộc chọn ít nhất 1 mục trong nhóm trước khi xác nhận (mặc định true)"),
});

export const askUserSchema = z.object({
  title: z.string().describe("Tiêu đề câu hỏi ngắn gọn"),
  description: z.string().optional().describe("Mô tả phụ 1 dòng (nếu cần)"),
  groups: z
    .array(askUserGroupSchema)
    .min(1)
    .max(3)
    .describe("Danh sách 1 đến 3 nhóm lựa chọn cần hỏi người dùng"),
  confirmLabel: z.string().optional().describe("Nhãn nút xác nhận (mặc định: 'Xác nhận')"),
  allowSkip: z.boolean().optional().describe("Hiển thị nút Bỏ qua (mặc định true)"),
});

export type AskUserArgs = z.infer<typeof askUserSchema>;

export interface AskUserResult {
  skipped?: boolean;
  answers?: Record<string, string | string[]>;
}

function parseAskUserResult(raw: string | undefined): AskUserResult | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null) {
      return parsed as AskUserResult;
    }
  } catch {
    return null;
  }
  return null;
}

export function AskUserCard({
  args,
  status,
  result,
  respond,
}: {
  args?: Partial<AskUserArgs>;
  status: ToolCallStatus;
  result?: string;
  respond?: (value: AskUserResult) => Promise<void>;
}) {
  const groups = args?.groups ?? [];
  const allowSkip = args?.allowSkip ?? true;
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (status === ToolCallStatus.InProgress) {
    return (
      <Surface
        variant="low"
        shape="xl"
        className="my-1.5 p-3 border border-outline-variant/35 space-y-2.5 w-full"
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant">
          <SlidersHorizontal className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
          <span>Đang chuẩn bị các lựa chọn…</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Skeleton className="h-7 w-24 rounded-lg" />
          <Skeleton className="h-7 w-28 rounded-lg" />
          <Skeleton className="h-7 w-20 rounded-lg" />
        </div>
      </Surface>
    );
  }

  if (status === ToolCallStatus.Complete) {
    const parsed = parseAskUserResult(result);
    const summaryParts =
      parsed?.answers && !parsed.skipped
        ? Object.entries(parsed.answers)
            .map(([groupId, value]) => {
              const group = groups.find((g) => g.id === groupId);
              const valText = Array.isArray(value) ? value.join(", ") : value;
              if (!valText) return null;
              return group?.label ? `${group.label}: ${valText}` : valText;
            })
            .filter((part): part is string => Boolean(part))
        : [];

    return (
      <Surface
        variant="low"
        shape="xl"
        className="my-1.5 px-3 py-2.5 border border-outline-variant/35 flex items-center gap-2 text-xs text-on-surface-variant w-full"
      >
        <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
        {parsed?.skipped ? (
          <span>Đã bỏ qua lựa chọn.</span>
        ) : summaryParts.length > 0 ? (
          <span className="leading-snug text-on-surface font-medium">
            {summaryParts.join(" · ")}
          </span>
        ) : (
          <span>Đã gửi phản hồi.</span>
        )}
      </Surface>
    );
  }

  const toggleOption = (groupId: string, option: string, multiSelect: boolean) => {
    setSelections((prev) => {
      const current = prev[groupId] ?? [];
      if (multiSelect) {
        const exists = current.includes(option);
        return {
          ...prev,
          [groupId]: exists ? current.filter((item) => item !== option) : [...current, option],
        };
      }
      return {
        ...prev,
        [groupId]: current[0] === option ? [] : [option],
      };
    });
  };

  const canConfirm =
    groups.length > 0 &&
    groups.every((group) => {
      const isRequired = group.required ?? true;
      if (!isRequired) return true;
      return (selections[group.id]?.length ?? 0) > 0;
    });

  const handleConfirm = async () => {
    if (!respond || !canConfirm || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const answers: Record<string, string | string[]> = {};
      for (const group of groups) {
        const picked = selections[group.id] ?? [];
        if (picked.length === 0) continue;
        answers[group.id] = group.multiSelect ? picked : picked[0];
      }
      await respond({ answers });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (!respond || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await respond({ skipped: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Surface
      variant="low"
      shape="2xl"
      className="my-1.5 p-3.5 border border-primary/25 space-y-3 w-full shadow-2xs"
    >
      <div className="flex items-start gap-2">
        <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5">
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-on-surface leading-snug">
            {args?.title || "Vui lòng chọn tùy chọn phù hợp"}
          </p>
          {args?.description && (
            <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
              {args.description}
            </p>
          )}
        </div>
      </div>

      {groups.map((group) => {
        const picked = selections[group.id] ?? [];
        const isMulti = Boolean(group.multiSelect);
        const useRowLayout = group.options.some((opt) => opt.length > 32);
        return (
          <div key={group.id} className="space-y-1.5">
            <p className="text-[11px] font-semibold text-on-surface-variant">{group.label}</p>
            {useRowLayout ? (
              <div className="flex flex-col gap-1.5">
                {group.options.map((option) => {
                  const isSelected = picked.includes(option);
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={isSubmitting}
                      onClick={() => toggleOption(group.id, option, isMulti)}
                      className={`w-full min-h-9 py-2 px-2.5 rounded-xl border text-left text-xs leading-snug transition-colors flex items-start gap-2 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                        isSelected
                          ? "bg-secondary-container border-primary/35 text-on-secondary-container font-medium"
                          : "bg-surface-container-lowest border-outline-variant/40 text-on-surface hover:bg-surface-container"
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${
                          isSelected
                            ? "bg-primary border-primary text-primary-foreground"
                            : "border-outline-variant bg-transparent"
                        }`}
                        aria-hidden="true"
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                      </span>
                      <span className="flex-1 whitespace-normal break-words">{option}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {group.options.map((option) => (
                  <Chip
                    key={option}
                    type="button"
                    variant="filter"
                    selected={picked.includes(option)}
                    disabled={isSubmitting}
                    onClick={() => toggleOption(group.id, option, isMulti)}
                    className="h-7 px-2.5 text-[11px]"
                  >
                    {option}
                  </Chip>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="pt-1 flex items-center justify-end gap-2 border-t border-outline-variant/25">
        {allowSkip && (
          <Button
            type="button"
            variant="text"
            size="xs"
            disabled={isSubmitting}
            onClick={handleSkip}
            leadingIcon={<X className="w-3.5 h-3.5" aria-hidden="true" />}
            className="h-7 px-2.5 text-[11px]"
          >
            Bỏ qua
          </Button>
        )}
        <Button
          type="button"
          variant="filled"
          size="xs"
          disabled={!canConfirm || isSubmitting}
          onClick={handleConfirm}
          className="h-7 px-3 text-[11px]"
        >
          {args?.confirmLabel || "Xác nhận"}
        </Button>
      </div>
    </Surface>
  );
}
