"use client";

import { useEffect, useRef } from "react";

const MAX_ACTIVITY_EVENTS = 15;
const MAX_LABEL_CHARS = 60;
const MAX_PAGE_DATA_CHARS = 6000;

const PAGE_CONTEXT_PREFIX_RE = /^\s*<page_context>[\s\S]*?<\/page_context>\s*/i;

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "access_token",
  "refresh_token",
  "code",
  "key",
  "secret",
  "password",
  "invite",
  "invitation",
  "otp",
]);

const INTERACTIVE_MAIN_SELECTOR = [
  "button",
  '[role="tab"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  "a[href]",
  "[data-ai-action]",
  "summary",
].join(", ");

const INTERACTIVE_PORTAL_SELECTOR = [
  '[role="option"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
].join(", ");

const KEYBOARD_TRACKED_SELECTOR = [
  '[role="option"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="tab"]',
].join(", ");

const activityBuffer: string[] = [];

function collapseText(raw: string | null | undefined, maxChars = MAX_LABEL_CHARS): string {
  const cleaned = (raw ?? "")
    .replace(/<\/?page_context[^>]*>/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

function isIgnoredElement(el: Element | null): boolean {
  if (!el) return true;
  if (el.closest("[data-ai-ignore], [data-ai-private]")) return true;
  if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return true;
  return false;
}

function isInsideTrackedSurface(el: Element): boolean {
  return Boolean(el.closest('main, [role="dialog"], [role="alertdialog"]'));
}

function resolveAriaLabelledBy(el: Element): string {
  const rawIds = el.getAttribute("aria-labelledby")?.trim();
  if (!rawIds || typeof document === "undefined") return "";
  const parts: string[] = [];
  for (const id of rawIds.split(/\s+/)) {
    if (!id) continue;
    const refEl = document.getElementById(id);
    const text = collapseText(refEl?.textContent);
    if (text) parts.push(text);
  }
  return collapseText(parts.join(" "));
}

function getElementLabel(el: Element): string {
  const explicit =
    el.getAttribute("data-ai-label") || el.getAttribute("aria-label") || el.getAttribute("title");
  if (explicit) {
    const label = collapseText(explicit);
    if (label) return label;
  }

  const labelledBy = resolveAriaLabelledBy(el);
  if (labelledBy) return labelledBy;

  const textOwn = collapseText(el.textContent);
  if (textOwn) return textOwn;

  // Fallback for controls whose visual label is external (e.g. Base UI Checkbox/Switch, native inputs)
  if (el.id && typeof document !== "undefined") {
    const labelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    const text = collapseText(labelEl?.textContent);
    if (text) return text;
  }
  const parentLabel = el.closest("label");
  if (parentLabel) {
    const text = collapseText(parentLabel.textContent);
    if (text) return text;
  }

  return "";
}

/**
 * Sanitizes a path+query string before injecting into `<page_context>`:
 * - Redacts sensitive query parameter values (`token`, `code`, `key`, `secret`, `password`, etc.)
 * - Strips control newlines and accidental `</page_context>` tag sequences.
 */
export function sanitizeUrlForContext(rawUrl: string): string {
  const stripped = (rawUrl || "")
    .replace(/<\/?page_context[^>]*>/gi, "")
    .replace(/[\r\n]+/g, " ")
    .trim();
  if (!stripped) return "/";

  const qIdx = stripped.indexOf("?");
  if (qIdx < 0) return stripped;

  const pathname = stripped.slice(0, qIdx) || "/";
  const search = stripped.slice(qIdx + 1);
  try {
    const params = new URLSearchParams(search);
    const safeParams = new URLSearchParams();
    for (const [key, value] of params.entries()) {
      const lower = key.toLowerCase();
      if (
        SENSITIVE_QUERY_KEYS.has(lower) ||
        lower.includes("token") ||
        lower.includes("secret") ||
        lower.includes("password")
      ) {
        safeParams.append(key, "[REDACTED]");
      } else {
        safeParams.append(key, value);
      }
    }
    const rebuilt = safeParams.toString();
    return rebuilt ? `${pathname}?${rebuilt}` : pathname;
  } catch {
    return pathname;
  }
}

export function getCurrentFullUrl(): string {
  if (typeof window === "undefined") return "";
  return sanitizeUrlForContext(`${window.location.pathname}${window.location.search}`);
}

export function pushUserActivityEvent(entry: string): void {
  const cleaned = collapseText(entry, 140);
  if (!cleaned) return;
  // Deduplicate consecutive identical entries (e.g. double-clicks or keyboard+click synthesis)
  if (activityBuffer[activityBuffer.length - 1] === cleaned) return;
  activityBuffer.push(cleaned);
  if (activityBuffer.length > MAX_ACTIVITY_EVENTS) {
    activityBuffer.splice(0, activityBuffer.length - MAX_ACTIVITY_EVENTS);
  }
}

export function drainUserActivityEvents(): string[] {
  if (activityBuffer.length === 0) return [];
  return activityBuffer.splice(0, activityBuffer.length);
}

export function clearUserActivityEvents(): void {
  activityBuffer.length = 0;
}

function recordInteractiveControl(control: Element, isPortal: boolean): void {
  if (isIgnoredElement(control)) return;
  if (
    (control instanceof HTMLButtonElement && control.disabled) ||
    control.getAttribute("aria-disabled") === "true"
  ) {
    return;
  }

  const label = getElementLabel(control);
  if (!label) return;

  const role = control.getAttribute("role");
  if (isPortal) {
    const verb = role === "option" ? "Chọn mục" : "Chọn menu";
    pushUserActivityEvent(`${verb} "${label}"`);
    return;
  }

  if (role === "tab") {
    pushUserActivityEvent(`Chọn tab "${label}"`);
  } else if (role === "switch" || role === "checkbox" || role === "radio") {
    pushUserActivityEvent(`Chuyển tùy chọn "${label}"`);
  } else if (control.tagName === "A") {
    pushUserActivityEvent(`Mở liên kết "${label}"`);
  } else {
    pushUserActivityEvent(`Nhấn "${label}"`);
  }
}

/**
 * Tracks high-signal user interactions (route/tab URL changes, clicks & keyboard activations on
 * buttons/tabs/menus/options/switches/checkboxes, and native select/checkbox/radio changes)
 * into a bounded in-memory ring buffer.
 * Ignores `[data-ai-ignore]`, `[data-ai-private]`, and NEVER captures typed input/textarea values.
 */
export function useTrackUserActivity(currentUrl: string): void {
  const prevUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const safeUrl = sanitizeUrlForContext(currentUrl);
    if (!safeUrl) return;
    if (prevUrlRef.current !== null && prevUrlRef.current !== safeUrl) {
      pushUserActivityEvent(`Chuyển tới ${safeUrl}`);
    }
    prevUrlRef.current = safeUrl;
  }, [currentUrl]);

  useEffect(() => {
    if (typeof document === "undefined") return;

    const handleClick = (e: MouseEvent) => {
      const rawTarget = e.target;
      if (!(rawTarget instanceof Element)) return;
      if (isIgnoredElement(rawTarget)) return;

      // 1. Portal options / menu items (e.g. Base UI Select, Menu, Combobox popups)
      const portalItem = rawTarget.closest(INTERACTIVE_PORTAL_SELECTOR);
      if (portalItem) {
        recordInteractiveControl(portalItem, true);
        return;
      }

      // 2. Interactive controls inside <main> or active modal dialogs
      const control = rawTarget.closest(INTERACTIVE_MAIN_SELECTOR);
      if (!control || !isInsideTrackedSurface(control)) return;
      recordInteractiveControl(control, false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const rawTarget = e.target;
      if (!(rawTarget instanceof Element)) return;
      if (isIgnoredElement(rawTarget)) return;

      const control = rawTarget.closest(KEYBOARD_TRACKED_SELECTOR);
      if (!control) return;
      const isPortal = control.matches(INTERACTIVE_PORTAL_SELECTOR);
      if (!isPortal && !isInsideTrackedSurface(control)) return;
      recordInteractiveControl(control, isPortal);
    };

    const handleChange = (e: Event) => {
      const rawTarget = e.target;
      if (!(rawTarget instanceof Element)) return;
      if (isIgnoredElement(rawTarget) || !isInsideTrackedSurface(rawTarget)) return;

      if (rawTarget instanceof HTMLSelectElement) {
        const selectedOption = rawTarget.options[rawTarget.selectedIndex];
        const optionLabel = collapseText(selectedOption?.textContent || selectedOption?.value);
        if (!optionLabel) return;
        const fieldLabel = getElementLabel(rawTarget);
        pushUserActivityEvent(
          fieldLabel && fieldLabel !== optionLabel
            ? `Đổi "${fieldLabel}" → "${optionLabel}"`
            : `Chọn "${optionLabel}"`,
        );
        return;
      }

      if (
        rawTarget instanceof HTMLInputElement &&
        (rawTarget.type === "checkbox" || rawTarget.type === "radio")
      ) {
        const fieldLabel = getElementLabel(rawTarget);
        if (!fieldLabel) return;
        if (rawTarget.type === "radio") {
          if (rawTarget.checked) {
            pushUserActivityEvent(`Chọn "${fieldLabel}"`);
          }
        } else {
          pushUserActivityEvent(`${rawTarget.checked ? "Bật" : "Tắt"} "${fieldLabel}"`);
        }
      }
    };

    document.addEventListener("click", handleClick, true);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("change", handleChange, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("change", handleChange, true);
      clearUserActivityEvents();
    };
  }, []);
}

export function buildPageContextBlock({
  currentUrl,
  recentEvents = [],
  pageData,
}: {
  currentUrl: string;
  recentEvents?: string[];
  pageData?: unknown;
}): string {
  const safeUrl = sanitizeUrlForContext(currentUrl);
  const lines: string[] = [`Trang hiện tại: ${safeUrl}`];

  if (recentEvents.length > 0) {
    lines.push("Hoạt động gần đây của người dùng:");
    for (const ev of recentEvents) {
      lines.push(`- ${ev}`);
    }
  }

  if (pageData !== undefined && pageData !== null) {
    try {
      const serialized = JSON.stringify(pageData).replace(/<\/?page_context[^>]*>/gi, "");
      if (serialized && serialized !== "{}" && serialized !== "null") {
        const clipped =
          serialized.length > MAX_PAGE_DATA_CHARS
            ? `${serialized.slice(0, MAX_PAGE_DATA_CHARS)}…`
            : serialized;
        lines.push(`Dữ liệu trang hiện tại: ${clipped}`);
      }
    } catch {
      // Skip non-serializable page data
    }
  }

  return `<page_context>\n${lines.join("\n")}\n</page_context>`;
}

export function prependPageContextBlock(userText: string, pageContextBlock: string): string {
  if (!pageContextBlock) return userText;
  return userText ? `${pageContextBlock}\n\n${userText}` : pageContextBlock;
}

/**
 * Strips the leading `<page_context>...</page_context>` metadata block so user chat bubbles
 * display only what the user actually typed.
 */
export function stripPageContextBlock(text: string): string {
  return (text || "").replace(PAGE_CONTEXT_PREFIX_RE, "");
}
