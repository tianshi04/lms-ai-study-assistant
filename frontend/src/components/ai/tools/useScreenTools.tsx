"use client";

import { AlertCircle, CheckCircle2, Eye, Zap } from "lucide-react";
import { ToolCallStatus, useFrontendTool, useHumanInTheLoop } from "@copilotkit/react-core/v2";
import { z } from "zod";
import { Surface } from "@/components/ui/Surface";
import { captureCurrentScreenSnapshot } from "@/lib/ai_screen_snapshot";
import { executePageAction, type ExecutePageActionResult } from "@/lib/ai_page_actions";
import {
  PageActionConfirmCard,
  requestPageActionSchema,
} from "@/components/ai/PageActionConfirmCard";

const readCurrentScreenSchema = z.object({
  focus: z
    .string()
    .optional()
    .describe("Phần nội dung hoặc thao tác cụ thể trên màn hình cần chú ý (tùy chọn)"),
});

const runSafePageActionSchema = z.object({
  actionId: z
    .string()
    .describe(
      "Mã hành động (id) có policy='auto' lấy từ danh sách availableActions của readCurrentScreen",
    ),
  value: z
    .string()
    .optional()
    .describe("Giá trị tham số truyền vào hành động nếu action hỗ trợ (theo paramsHint)"),
});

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
 * Registers the 3 general, KV-cache-friendly screen & page-action tools:
 * 1. `readCurrentScreen`: on-demand Semantic DOM snapshot + opt-in availableActions list.
 * 2. `runSafePageAction`: immediate execution for `policy: "auto"` page actions only.
 * 3. `requestPageAction`: HITL approval card for `policy: "confirm"` page actions.
 */
export function useScreenTools({ agentId }: { agentId?: string } = {}) {
  useFrontendTool(
    {
      agentId,
      name: "readCurrentScreen",
      description:
        "Đọc nội dung đang hiển thị trên màn hình hiện tại (tiêu đề, bảng, danh sách, thẻ) và lấy danh sách các hành động (availableActions) mà trang hiện tại hỗ trợ. Hãy gọi tool này khi người dùng hỏi về 'trang này', 'danh sách đang xem', 'bảng trên', hoặc muốn thao tác trực tiếp trên giao diện hiện tại.",
      parameters: readCurrentScreenSchema,
      followUp: true,
      handler: async () => {
        const snapshot = captureCurrentScreenSnapshot();
        return JSON.stringify(snapshot);
      },
      render: ({ status }) => {
        const isDone = status === ToolCallStatus.Complete;
        return (
          <Surface
            variant="low"
            shape="xl"
            border="default"
            padding="sm"
            className="my-1 inline-flex items-center gap-2"
          >
            <Eye className="size-3.5 text-primary shrink-0" aria-hidden="true" />
            <span className="text-xs text-on-surface-variant">
              {isDone ? "Đã đọc nội dung màn hình hiện tại" : "Đang đọc nội dung màn hình…"}
            </span>
          </Surface>
        );
      },
    },
    [agentId],
  );

  useFrontendTool(
    {
      agentId,
      name: "runSafePageAction",
      description:
        "Thực thi ngay một hành động an toàn (policy='auto') trên trang hiện tại (ví dụ: tìm kiếm, lọc, sắp xếp, xóa bộ lọc, chuyển tab). Chỉ dùng actionId lấy từ availableActions của readCurrentScreen.",
      parameters: runSafePageActionSchema,
      followUp: true,
      handler: async ({ actionId, value }) => {
        const res = await executePageAction(actionId, value, { expectedPolicy: "auto" });
        return JSON.stringify(res);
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
              <span className="text-xs text-on-surface-variant">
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
            <span className="text-xs text-on-surface font-medium">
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
        "Hiển thị thẻ xác nhận HITL tổng quát cho người dùng xem trước, sửa trực tiếp (fields), chọn lọc mục (items) hoặc hủy kèm góp ý trước khi thực hiện một hành động có policy='confirm' trên trang hiện tại. Luôn lấy actionId từ availableActions của readCurrentScreen.",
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
