"use client";

import { useEffect, useRef } from "react";
import type { PageActionItem } from "@/lib/ai/course_authoring";
import { sanitizeUrlForContext } from "@/lib/ai_activity_buffer";
import {
  FILL_FORM_ACTION_ID,
  UI_CONTROL_PREFIX,
  fillForm,
  findUiControl,
  runUiControl,
} from "@/lib/ai_ui_controls";

export type PageActionPolicy = "auto" | "confirm";

/**
 * Declared by the page, never by the model. Anything but `write` always needs a manual
 * approval, even when the user turned on session auto-approve.
 */
export type PageActionRisk = "write" | "external" | "payment" | "destructive" | "unclassified";

export interface PageActionDescriptor {
  id: string;
  label: string;
  policy: PageActionPolicy;
  risk?: PageActionRisk;
  paramsHint?: string;
}

export interface RegisterPageActionInput {
  id: string;
  label: string;
  /** Defaults to "confirm" so state-changing actions stay opt-in for auto execution. */
  policy?: PageActionPolicy;
  risk?: PageActionRisk;
  paramsHint?: string;
  /** Whether this action is currently available on the screen (default: true). */
  enabled?: boolean;
  run: (value?: string) => void | string | Promise<void | string>;
}

export interface ExecutePageActionResult {
  ok: boolean;
  actionId: string;
  label?: string;
  policy?: PageActionPolicy;
  requiresConfirmation?: boolean;
  message: string;
}

interface RegisteredPageAction {
  id: string;
  label: string;
  policy: PageActionPolicy;
  risk?: PageActionRisk;
  paramsHint?: string;
  run: (value?: string) => void | string | Promise<void | string>;
}

const pageActionRegistry = new Map<string, RegisteredPageAction>();

export function registerPageAction(input: RegisterPageActionInput): () => void {
  const normalizedId = input.id.trim();
  if (!normalizedId) return () => {};

  const entry: RegisteredPageAction = {
    id: normalizedId,
    label: input.label.trim() || normalizedId,
    policy: input.policy ?? "confirm",
    risk: input.risk,
    paramsHint: input.paramsHint?.trim() || undefined,
    run: input.run,
  };
  pageActionRegistry.set(normalizedId, entry);

  return () => {
    if (pageActionRegistry.get(normalizedId) === entry) {
      pageActionRegistry.delete(normalizedId);
    }
  };
}

/**
 * Registers a page-scoped action that the AI agent can discover via `read_file("/live/screen.md")`
 * and execute via `runSafePageAction` (policy: "auto") or `requestPageAction` (policy: "confirm").
 */
export function usePageAction(input: RegisterPageActionInput): void {
  const runRef = useRef(input.run);
  runRef.current = input.run;

  const { id, label, policy = "confirm", risk, paramsHint, enabled = true } = input;

  useEffect(() => {
    if (!enabled) return;
    return registerPageAction({
      id,
      label,
      policy,
      risk,
      paramsHint,
      run: (value) => runRef.current(value),
    });
  }, [enabled, id, label, policy, risk, paramsHint]);
}

export function listAvailablePageActions(): PageActionDescriptor[] {
  return Array.from(pageActionRegistry.values(), ({ id, label, policy, risk, paramsHint }) => ({
    id,
    label,
    policy,
    risk,
    paramsHint,
  }));
}

/** Any other control on the page, run exactly as if the user pressed it. */
function resolveUiAction(actionId: string): RegisteredPageAction | null {
  if (actionId === FILL_FORM_ACTION_ID) {
    return {
      id: actionId,
      label: "Điền nhiều ô trên trang",
      policy: "auto",
      run: (value) => fillForm(value ?? ""),
    };
  }
  if (!actionId.startsWith(UI_CONTROL_PREFIX)) return null;
  const control = findUiControl(actionId);
  if (!control || control.verdict.policy === "manual") return null;
  const { label, context, verdict } = control;
  return {
    id: actionId,
    label: context && context !== label ? `${label} (${context})` : label,
    policy: verdict.policy,
    risk: verdict.policy === "confirm" ? verdict.risk : undefined,
    run: (value) => runUiControl(control, parsePageActionPayload(value).raw),
  };
}

function findAction(actionId: string): RegisteredPageAction | null {
  return pageActionRegistry.get(actionId) ?? resolveUiAction(actionId);
}

export function lookupPageAction(actionId: string): PageActionDescriptor | null {
  const trimmedId = actionId.trim();
  if (!trimmedId) return null;

  const action = findAction(trimmedId);
  if (!action) return null;
  const { id, label, policy, risk, paramsHint } = action;
  return { id, label, policy, risk, paramsHint };
}

export interface ParsedPageActionPayload {
  fields: Record<string, string>;
  selectedIds: string[];
  /** Approved items with the values as edited by the user on the confirmation card. */
  items: PageActionItem[];
  raw: string;
}

/**
 * Parses either a plain string value or a structured JSON payload emitted by
 * the generic HITL `PageActionConfirmCard` (`{ fields, selectedIds, value }`).
 */
export function parsePageActionPayload(value?: string): ParsedPageActionPayload {
  const raw = (value ?? "").trim();
  if (!raw) {
    return { fields: {}, selectedIds: [], items: [], raw: "" };
  }
  if (raw.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null) {
        const rec = parsed as Record<string, unknown>;
        const fields: Record<string, string> = {};
        if (typeof rec.fields === "object" && rec.fields !== null) {
          for (const [k, v] of Object.entries(rec.fields as Record<string, unknown>)) {
            if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
              fields[k] = String(v);
            }
          }
        } else {
          for (const [k, v] of Object.entries(rec)) {
            if (k === "selectedIds" || k === "items" || k === "value") continue;
            if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
              fields[k] = String(v);
            }
          }
        }
        const selectedIds = Array.isArray(rec.selectedIds)
          ? rec.selectedIds.filter((id): id is string => typeof id === "string")
          : [];
        const innerRaw = typeof rec.value === "string" ? rec.value : raw;
        const items = Array.isArray(rec.items) ? (rec.items as PageActionItem[]) : [];
        return { fields, selectedIds, items, raw: innerRaw };
      }
    } catch {
      // Fallback to raw string
    }
  }
  return { fields: {}, selectedIds: [], items: [], raw };
}

export async function executePageAction(
  actionId: string,
  value: string | undefined,
  options: { expectedPolicy: PageActionPolicy },
): Promise<ExecutePageActionResult> {
  const trimmedId = actionId.trim();
  if (!trimmedId) {
    return {
      ok: false,
      actionId,
      message: "Thiếu mã hành động (actionId).",
    };
  }

  const action = findAction(trimmedId);
  if (action) {
    if (options.expectedPolicy === "auto" && action.policy !== "auto") {
      return {
        ok: false,
        actionId: trimmedId,
        label: action.label,
        policy: action.policy,
        requiresConfirmation: true,
        message: `Hành động "${action.label}" yêu cầu xác nhận từ người dùng. Hãy gọi requestPageAction thay vì runSafePageAction.`,
      };
    }

    try {
      const customMessage = await action.run(value);
      return {
        ok: true,
        actionId: trimmedId,
        label: action.label,
        policy: action.policy,
        message:
          typeof customMessage === "string" && customMessage.trim()
            ? customMessage.trim()
            : `Đã thực hiện hành động: ${action.label}.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Lỗi không xác định";
      return {
        ok: false,
        actionId: trimmedId,
        label: action.label,
        policy: action.policy,
        message: `Không thể thực hiện "${action.label}": ${msg}`,
      };
    }
  }

  const currentPath =
    typeof window !== "undefined"
      ? sanitizeUrlForContext(`${window.location.pathname}${window.location.search}`)
      : "";
  return {
    ok: false,
    actionId: trimmedId,
    message: currentPath
      ? `Hành động "${trimmedId}" không khả dụng trên trang hiện tại (${currentPath}).`
      : `Hành động "${trimmedId}" không khả dụng trên màn hình hiện tại.`,
  };
}
