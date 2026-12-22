"use client";

import { listAvailablePageActions, type PageActionDescriptor } from "@/lib/ai_page_actions";
import { sanitizeUrlForContext } from "@/lib/ai_activity_buffer";
import { readPageOutline } from "@/lib/ai_page_outline";
import { describeUiControls, getVisibleMain } from "@/lib/ai_ui_controls";

const MAX_SCREEN_SNAPSHOT_CHARS = 6000;
const MAX_TABLE_ROWS = 12;
const MAX_LINK_TEXT_CHARS = 160;

const SKIPPED_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "SVG",
  "CANVAS",
  "IFRAME",
  "TEMPLATE",
  "HEAD",
  "META",
  "LINK",
]);

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TR",
  "UL",
]);

export interface ScreenSnapshotResult {
  path: string;
  title: string;
  heading: string;
  blocked: boolean;
  reason?: string;
  content: string;
  /** Structured entities with real ids published by the page (see `usePageOutline`). */
  outline: string[];
  availableActions: PageActionDescriptor[];
  /** Every other control on the page, usable through its `ui-*` id. */
  uiControls: string[];
}

function shouldSkipElement(el: Element): boolean {
  if (SKIPPED_TAGS.has(el.tagName)) return true;
  if (
    el.hasAttribute("data-ai-ignore") ||
    el.hasAttribute("data-ai-private") ||
    el.hasAttribute("hidden") ||
    el.getAttribute("aria-hidden") === "true" ||
    el.classList.contains("hidden") ||
    el.classList.contains("invisible") ||
    el.classList.contains("sr-only")
  ) {
    return true;
  }
  if (el instanceof HTMLInputElement) {
    const t = (el.type || "").toLowerCase();
    if (t === "password" || t === "hidden" || t === "file") {
      return true;
    }
  }
  return false;
}

function normalizeInlineText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function getInternalHref(el: Element | null): string {
  const href = el?.getAttribute("href") ?? "";
  return href.startsWith("/") && !href.startsWith("//") ? href : "";
}

function serializeTable(table: HTMLTableElement, budgetRemaining: number): string {
  const lines: string[] = [];
  const rows = Array.from(table.querySelectorAll("tr")).slice(0, MAX_TABLE_ROWS);
  for (const row of rows) {
    if (shouldSkipElement(row)) continue;
    const cells = Array.from(row.querySelectorAll("th, td"))
      .filter((cell) => !shouldSkipElement(cell))
      .map((cell) => normalizeInlineText(cell.textContent ?? "").slice(0, 80));
    if (cells.some(Boolean)) {
      const line = `| ${cells.join(" | ")} |`;
      if (lines.join("\n").length + line.length > budgetRemaining) break;
      lines.push(line);
    }
  }
  return lines.join("\n");
}

function walkNode(node: Node, chunks: string[], state: { length: number }): void {
  if (state.length >= MAX_SCREEN_SNAPSHOT_CHARS) return;

  if (node.nodeType === Node.TEXT_NODE) {
    const text = normalizeInlineText(node.textContent ?? "");
    if (!text) return;
    const next = `${text} `;
    chunks.push(next);
    state.length += next.length;
    return;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  if (shouldSkipElement(el)) return;

  const tag = el.tagName;

  if (tag === "H1" || tag === "H2" || tag === "H3") {
    const headingText = normalizeInlineText(el.textContent ?? "");
    if (headingText) {
      const prefix = tag === "H1" ? "# " : tag === "H2" ? "## " : "### ";
      const href = getInternalHref(el.querySelector("a[href]"));
      const line = `\n${prefix}${href ? `[${headingText}](${href})` : headingText}\n`;
      chunks.push(line);
      state.length += line.length;
    }
    return;
  }

  if (tag === "A") {
    const href = getInternalHref(el);
    const linkText = normalizeInlineText(
      el.getAttribute("aria-label") || el.textContent || "",
    ).slice(0, MAX_LINK_TEXT_CHARS);
    if (href && linkText) {
      const line = `[${linkText}](${href}) `;
      chunks.push(line);
      state.length += line.length;
      return;
    }
  }

  if (el.getAttribute("role") === "tab" && el.getAttribute("aria-selected") === "true") {
    const tabText = normalizeInlineText(el.textContent ?? "");
    if (tabText) {
      const line = `\n[Tab đang chọn: ${tabText}]\n`;
      chunks.push(line);
      state.length += line.length;
    }
    return;
  }

  if (el.getAttribute("role") === "checkbox" || el.getAttribute("role") === "switch") {
    const checked = el.getAttribute("aria-checked") === "true";
    const label =
      el.getAttribute("aria-label")?.trim() || normalizeInlineText(el.textContent ?? "");
    const line = `[${checked ? "x" : " "} ${label || "Tùy chọn"}] `;
    chunks.push(line);
    state.length += line.length;
    return;
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const val = normalizeInlineText(el.value);
    if (val) {
      const label =
        el.getAttribute("aria-label")?.trim() || el.getAttribute("placeholder")?.trim() || el.name;
      const line = `\n[Ô nhập ${label || "dữ liệu"}: "${val.slice(0, 300)}"]\n`;
      chunks.push(line);
      state.length += line.length;
    }
    return;
  }

  if (el instanceof HTMLTableElement) {
    const tableText = serializeTable(el, MAX_SCREEN_SNAPSHOT_CHARS - state.length);
    if (tableText) {
      const block = `\n${tableText}\n`;
      chunks.push(block);
      state.length += block.length;
    }
    return;
  }

  const isBlock = BLOCK_TAGS.has(tag);
  if (isBlock) {
    chunks.push("\n");
    state.length += 1;
  }

  for (const child of el.childNodes) {
    if (state.length >= MAX_SCREEN_SNAPSHOT_CHARS) break;
    walkNode(child, chunks, state);
  }

  if (isBlock) {
    chunks.push("\n");
    state.length += 1;
  }
}

export function getPrimaryPageHeading(): string {
  if (typeof document === "undefined") return "";
  const root = getVisibleMain();
  const h1 = root.querySelector("h1");
  if (!h1 || shouldSkipElement(h1)) return "";
  return normalizeInlineText(h1.textContent ?? "").slice(0, 160);
}

/**
 * Captures a compact, sanitized semantic snapshot of `<main>` along with
 * page actions (`usePageAction`) and every other usable control.
 * Disabled on `/learn/*` which has its own 4-tier Socratic context and graded-exam guardrails.
 */
export function captureCurrentScreenSnapshot(): ScreenSnapshotResult {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      path: "",
      title: "",
      heading: "",
      blocked: true,
      reason: "Không thể đọc DOM trên máy chủ.",
      content: "",
      outline: [],
      availableActions: [],
      uiControls: [],
    };
  }

  const pathname = window.location.pathname;
  const path = sanitizeUrlForContext(`${pathname}${window.location.search}`);
  const title = document.title.trim();
  const heading = getPrimaryPageHeading();

  if (pathname === "/learn" || pathname.startsWith("/learn/")) {
    return {
      path,
      title,
      heading,
      blocked: true,
      reason: "Trang học bài đã có Trợ lý AI Học tập riêng với ngữ cảnh bài học.",
      content: "",
      outline: [],
      availableActions: [],
      uiControls: [],
    };
  }

  const root = getVisibleMain();
  const chunks: string[] = [];
  const state = { length: 0 };

  // Include open portaled Dialogs / Drawers (outside <main> and outside the AI sidebar) first
  // so the AI immediately sees active modal/drawer forms, errors, and warnings.
  const openOverlays = Array.from(
    document.querySelectorAll('[role="dialog"], [role="alertdialog"]'),
  ).filter((el) => !root.contains(el) && !el.closest("[data-ai-ignore]") && !shouldSkipElement(el));
  for (const overlay of openOverlays) {
    if (state.length >= MAX_SCREEN_SNAPSHOT_CHARS) break;
    const header = "\n[Ngăn / Hộp thoại đang mở]\n";
    chunks.push(header);
    state.length += header.length;
    walkNode(overlay, chunks, state);
    const divider = "\n---\n";
    chunks.push(divider);
    state.length += divider.length;
  }

  walkNode(root, chunks, state);

  const rawText = chunks
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const truncated =
    rawText.length > MAX_SCREEN_SNAPSHOT_CHARS
      ? `${rawText.slice(0, MAX_SCREEN_SNAPSHOT_CHARS).trimEnd()}\n… (đã rút gọn nội dung màn hình)`
      : rawText;

  const sanitized = truncated.replace(/<\/?untrusted_screen_content[^>]*>/gi, "");

  const content = sanitized
    ? `<untrusted_screen_content>\n${sanitized}\n</untrusted_screen_content>`
    : "<untrusted_screen_content>(Trang hiện không có nội dung văn bản hiển thị)</untrusted_screen_content>";

  return {
    path,
    title,
    heading,
    blocked: false,
    content,
    outline: readPageOutline(),
    availableActions: listAvailablePageActions(),
    uiControls: describeUiControls(),
  };
}
