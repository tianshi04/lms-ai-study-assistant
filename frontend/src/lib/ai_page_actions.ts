"use client";

import { useEffect, useRef } from "react";
import type { PageActionItem } from "@/lib/ai/course_authoring";
import { sanitizeUrlForContext } from "@/lib/ai_activity_buffer";

export type PageActionPolicy = "auto" | "confirm";

/**
 * Declared by the page, never by the model. Anything but `write` always needs a manual
 * approval, even when the user turned on session auto-approve.
 */
export type PageActionRisk = "write" | "external" | "payment" | "destructive";

export interface PageActionDescriptor {
  id: string;
  label: string;
  policy: PageActionPolicy;
  risk?: PageActionRisk;
  paramsHint?: string;
  source: "hook" | "dom";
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

function isElementIgnoredOrHidden(el: Element): boolean {
  if (
    el.closest("[data-ai-ignore], [data-ai-private]") ||
    el.hasAttribute("hidden") ||
    el.getAttribute("aria-hidden") === "true" ||
    el.classList.contains("hidden") ||
    el.classList.contains("invisible")
  ) {
    return true;
  }
  if (el instanceof HTMLButtonElement && el.disabled) {
    return true;
  }
  if (el.getAttribute("aria-disabled") === "true") {
    return true;
  }
  return false;
}

function getDomActionLabel(el: Element, fallbackId: string): string {
  const explicit = el.getAttribute("data-ai-label")?.trim();
  if (explicit) return explicit;
  const ariaLabel = el.getAttribute("aria-label")?.trim();
  if (ariaLabel) return ariaLabel;
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text) return text.slice(0, 120);
  return fallbackId;
}

function getDomActionPolicy(el: Element): PageActionPolicy {
  return el.getAttribute("data-ai-policy") === "auto" ? "auto" : "confirm";
}

function findDomActionElement(actionId: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const root = document.querySelector("main") ?? document.body;
  const candidates = root.querySelectorAll<HTMLElement>("[data-ai-action]");
  for (const el of candidates) {
    if (el.getAttribute("data-ai-action")?.trim() === actionId && !isElementIgnoredOrHidden(el)) {
      return el;
    }
  }
  return null;
}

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
  const actions: PageActionDescriptor[] = [];
  const seen = new Set<string>();

  for (const entry of pageActionRegistry.values()) {
    seen.add(entry.id);
    actions.push({
      id: entry.id,
      label: entry.label,
      policy: entry.policy,
      risk: entry.risk,
      paramsHint: entry.paramsHint,
      source: "hook",
    });
  }

  if (typeof document !== "undefined") {
    const root = document.querySelector("main") ?? document.body;
    const domNodes = root.querySelectorAll("[data-ai-action]");
    for (const el of domNodes) {
      const id = el.getAttribute("data-ai-action")?.trim();
      if (!id || seen.has(id) || isElementIgnoredOrHidden(el)) continue;
      seen.add(id);
      const paramsHint = el.getAttribute("data-ai-params-hint")?.trim() || undefined;
      actions.push({
        id,
        label: getDomActionLabel(el, id),
        policy: getDomActionPolicy(el),
        paramsHint,
        source: "dom",
      });
    }
  }

  return actions;
}

export function lookupPageAction(actionId: string): PageActionDescriptor | null {
  const trimmedId = actionId.trim();
  if (!trimmedId) return null;

  const hookEntry = pageActionRegistry.get(trimmedId);
  if (hookEntry) {
    return {
      id: hookEntry.id,
      label: hookEntry.label,
      policy: hookEntry.policy,
      risk: hookEntry.risk,
      paramsHint: hookEntry.paramsHint,
      source: "hook",
    };
  }

  const domEl = findDomActionElement(trimmedId);
  if (domEl) {
    return {
      id: trimmedId,
      label: getDomActionLabel(domEl, trimmedId),
      policy: getDomActionPolicy(domEl),
      paramsHint: domEl.getAttribute("data-ai-params-hint")?.trim() || undefined,
      source: "dom",
    };
  }

  return null;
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

  const hookEntry = pageActionRegistry.get(trimmedId);
  if (hookEntry) {
    if (options.expectedPolicy === "auto" && hookEntry.policy !== "auto") {
      return {
        ok: false,
        actionId: trimmedId,
        label: hookEntry.label,
        policy: hookEntry.policy,
        requiresConfirmation: true,
        message: `Hành động "${hookEntry.label}" yêu cầu xác nhận từ người dùng. Hãy gọi requestPageAction thay vì runSafePageAction.`,
      };
    }

    try {
      const customMessage = await hookEntry.run(value);
      return {
        ok: true,
        actionId: trimmedId,
        label: hookEntry.label,
        policy: hookEntry.policy,
        message:
          typeof customMessage === "string" && customMessage.trim()
            ? customMessage.trim()
            : `Đã thực hiện hành động: ${hookEntry.label}.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Lỗi không xác định";
      return {
        ok: false,
        actionId: trimmedId,
        label: hookEntry.label,
        policy: hookEntry.policy,
        message: `Không thể thực hiện "${hookEntry.label}": ${msg}`,
      };
    }
  }

  const domEl = findDomActionElement(trimmedId);
  if (domEl) {
    const label = getDomActionLabel(domEl, trimmedId);
    const policy = getDomActionPolicy(domEl);

    if (options.expectedPolicy === "auto" && policy !== "auto") {
      return {
        ok: false,
        actionId: trimmedId,
        label,
        policy,
        requiresConfirmation: true,
        message: `Hành động "${label}" yêu cầu xác nhận từ người dùng. Hãy gọi requestPageAction thay vì runSafePageAction.`,
      };
    }

    try {
      domEl.click();
      return {
        ok: true,
        actionId: trimmedId,
        label,
        policy,
        message: `Đã kích hoạt: ${label}.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Lỗi không xác định";
      return {
        ok: false,
        actionId: trimmedId,
        label,
        policy,
        message: `Không thể kích hoạt "${label}": ${msg}`,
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
