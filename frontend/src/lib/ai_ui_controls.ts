"use client";

import {
  classifyUiControl,
  type UiControlKind,
  type UiControlVerdict,
} from "@/lib/ai/ui_control_policy";

const MAX_CONTROLS = 120;
const MAX_LABEL_CHARS = 90;
const MAX_CONTEXT_CHARS = 90;
const MAX_CONTEXT_DEPTH = 7;
const SETTLE_MS = 500;
const POLL_MS = 150;
const MAX_WAIT_MS = 8_000;

const CONTROL_SELECTOR =
  "button, input, textarea, select, [role=button], [role=tab], [role=checkbox], [role=switch], [role=radio], [role=combobox], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]";
const PRIVATE_SELECTOR = "[data-ai-ignore], [data-ai-private]";
/** Toasts are dialogs too for assistive tech, but they never block the page. */
const TOAST_AREA_SELECTOR = "[role=region][aria-live]";
const DIALOG_SELECTOR = "[role=dialog], [role=alertdialog]";
const TOGGLE_ROLES = new Set(["checkbox", "switch", "radio"]);
const SKIPPED_INPUT_TYPES = new Set(["password", "hidden", "file", "submit", "image", "reset"]);
const TOGGLE_INPUT_TYPES = new Set(["checkbox", "radio"]);

/** Graded work, payments and sign-in are off limits even when the assistant is visible. */
const BLOCKED_PATH = /^\/(learn|assessments|payment|auth|invitations)(\/|$)/;

export const UI_CONTROL_PREFIX = "ui-";
export const FILL_FORM_ACTION_ID = "ui-fill-form";

export interface UiControl {
  id: string;
  kind: UiControlKind;
  label: string;
  context: string;
  value: string;
  verdict: UiControlVerdict;
  el: HTMLElement;
}

/**
 * Ids stay valid only while the same element keeps the same meaning: React may reuse a
 * button for another row, and an approval for one row must never run on the other.
 */
const issuedIds = new WeakMap<Element, { id: string; signature: string }>();
let nextId = 1;

function clip(text: string | null | undefined, max: number): string {
  const normalized = (text ?? "").replace(/\s+/g, " ").trim();
  return normalized.length > max ? `${normalized.slice(0, max)}…` : normalized;
}

function isVisible(el: Element): boolean {
  return el.checkVisibility({ visibilityProperty: true });
}

/** `cacheComponents` keeps previous routes mounted but hidden, so the first `<main>` may be stale. */
export function getVisibleMain(): Element {
  const mains = Array.from(document.querySelectorAll("main"));
  return mains.find(isVisible) ?? mains[0] ?? document.body;
}

function getOpenDialog(): Element | null {
  const dialogs = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).filter(
    (el) => isVisible(el) && !el.closest(PRIVATE_SELECTOR) && !el.closest(TOAST_AREA_SELECTOR),
  );
  return dialogs.at(-1) ?? null;
}

function getDialogTitle(dialog: Element | null): string {
  if (!dialog) return "";
  const titleId = dialog.getAttribute("aria-labelledby");
  const title = titleId ? document.getElementById(titleId) : dialog.querySelector("h1, h2, h3");
  return clip(title?.textContent || dialog.getAttribute("aria-label") || "Hộp thoại", 120);
}

function getKind(el: HTMLElement): UiControlKind | null {
  const role = el.getAttribute("role") ?? "";
  if (TOGGLE_ROLES.has(role)) return "toggle";
  if (role === "tab") return "tab";
  if (el instanceof HTMLSelectElement) return "select";
  if (el instanceof HTMLTextAreaElement) return "input";
  if (el instanceof HTMLInputElement) {
    if (SKIPPED_INPUT_TYPES.has(el.type)) return null;
    if (TOGGLE_INPUT_TYPES.has(el.type)) return "toggle";
    return "input";
  }
  return role === "combobox" ? "select" : "button";
}

function getLabel(el: HTMLElement, kind: UiControlKind): string {
  const labelledBy = el
    .getAttribute("aria-labelledby")
    ?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
  const nativeLabel =
    "labels" in el
      ? Array.from((el as HTMLInputElement).labels ?? [])
          .map((label) => label.textContent)
          .join(" ")
      : "";
  const ownText = kind === "button" || kind === "tab" ? el.textContent : "";
  const candidates = [
    el.getAttribute("aria-label"),
    labelledBy,
    nativeLabel,
    ownText,
    el.getAttribute("placeholder"),
    el.getAttribute("title"),
    kind === "button" || kind === "tab" ? "" : el.closest("label")?.textContent,
    el.getAttribute("name"),
  ];
  const label = candidates.find((text) => text?.trim());
  return clip(label ?? (kind === "button" ? "" : getCaption(el)), MAX_LABEL_CHARS);
}

function getValue(el: HTMLElement, kind: UiControlKind): string {
  if (kind === "toggle") {
    const checked =
      el instanceof HTMLInputElement ? el.checked : el.getAttribute("aria-checked") === "true";
    return checked ? "đang bật" : "đang tắt";
  }
  if (kind === "tab") return el.getAttribute("aria-selected") === "true" ? "đang chọn" : "";
  if (el instanceof HTMLSelectElement) return clip(el.selectedOptions[0]?.textContent, 60);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    return clip(el.value, 60);
  return kind === "select" ? clip(el.textContent, 60) : "";
}

/** Fields drawn without a linked label still sit next to their caption. */
function getCaption(el: HTMLElement): string {
  const own = clip(el.textContent, 200);
  let node = el.parentElement;
  for (let depth = 0; node && depth < 3; depth++, node = node.parentElement) {
    const text = clip(node.textContent, 200).replace(own, "").trim();
    if (text) return text;
  }
  return "";
}

/** Nearby text that tells two "Xóa" buttons apart: the closest block owning only this one. */
function getContext(
  el: HTMLElement,
  label: string,
  root: Element,
  siblings: HTMLElement[],
): string {
  let node = el.parentElement;
  for (let depth = 0; node && node !== root && depth < MAX_CONTEXT_DEPTH; depth++) {
    const owner = node;
    if (siblings.some((other) => other !== el && owner.contains(other))) return "";
    const text = clip(owner.textContent, MAX_CONTEXT_CHARS + label.length);
    if (text.length > label.length + 3) return clip(text, MAX_CONTEXT_CHARS);
    node = owner.parentElement;
  }
  return "";
}

/** Controls the user could use right now. An open dialog hides everything behind it. */
export function listUiControls(): UiControl[] {
  if (typeof document === "undefined" || BLOCKED_PATH.test(window.location.pathname)) return [];

  const dialog = getOpenDialog();
  const root = dialog ?? getVisibleMain();
  const menus = Array.from(document.querySelectorAll("[role=menu]")).filter(
    (menu) => isVisible(menu) && !root.contains(menu),
  );
  const dialogTitle = getDialogTitle(dialog);

  const found: Array<{ el: HTMLElement; kind: UiControlKind; label: string }> = [];
  for (const scope of [...menus, root]) {
    for (const el of scope.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
      if (found.length >= MAX_CONTROLS) break;
      const kind = getKind(el);
      if (
        !kind ||
        el.closest(PRIVATE_SELECTOR) ||
        el.closest("[aria-hidden=true], [inert]") ||
        el.matches(":disabled, [aria-disabled=true], [readonly]") ||
        !isVisible(el)
      ) {
        continue;
      }
      const label = getLabel(el, kind);
      if (label) found.push({ el, kind, label });
    }
  }

  return found.map(({ el, kind, label }) => {
    const siblings = found.filter((c) => c.kind === kind && c.label === label).map((c) => c.el);
    const context = getContext(el, label, root, siblings);
    const popup = el.getAttribute("aria-haspopup");
    const verdict = classifyUiControl({
      kind,
      label,
      dialogTitle,
      isDraft: Boolean(dialog || el.closest("form")),
      isSubmit: el instanceof HTMLButtonElement && el.type === "submit" && Boolean(el.form),
      isDisclosure: popup === "menu" || popup === "listbox" || popup === "dialog",
    });
    // Filling one field changes the text around the next one, but not what that field means.
    const isUniqueField = siblings.length === 1 && kind !== "button" && verdict.policy === "auto";
    const signature = [
      window.location.pathname,
      dialogTitle,
      kind,
      label,
      isUniqueField ? "" : context,
    ].join("\n");
    let issued = issuedIds.get(el);
    if (issued?.signature !== signature) {
      issued = { id: `${UI_CONTROL_PREFIX}${nextId++}`, signature };
      issuedIds.set(el, issued);
    }
    return { id: issued.id, kind, label, context, value: getValue(el, kind), verdict, el };
  });
}

const KIND_LABELS: Record<UiControlKind, string> = {
  button: "nút",
  tab: "tab",
  toggle: "bật/tắt",
  input: "ô nhập",
  select: "ô chọn",
};

/** Tells the assistant that something is hidden from it, or it would claim the page is empty. */
function describePrivateArea(): string[] {
  const hasPrivateArea = Array.from(getVisibleMain().querySelectorAll("[data-ai-private]")).some(
    isVisible,
  );
  return hasPrivateArea
    ? [
        "- (người dùng phải tự bấm) Trang có vùng riêng tư mà trợ lý không đọc được nhưng người dùng vẫn thấy (mật khẩu, mã kích hoạt, khóa bảo mật...). Hãy chỉ họ tự thao tác ở đó, đừng nói là trang không có.",
      ]
    : [];
}

export function describeUiControls(controls = listUiControls()): string[] {
  const lines = controls.map(({ id, kind, label, context, value, verdict }) => {
    const parts = [`${KIND_LABELS[kind]} "${label}"`];
    if (value) parts.push(`giá trị: "${value}"`);
    if (context && context !== label) parts.push(`ở: "${context}"`);
    return verdict.policy === "manual"
      ? `- (người dùng phải tự bấm) ${parts.join(" | ")}`
      : `- ${id} [${verdict.policy}] ${parts.join(" | ")}`;
  });
  return [...lines, ...describePrivateArea()];
}

export function findUiControl(id: string): UiControl | null {
  return listUiControls().find((control) => control.id === id) ?? null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Same event order as a real press: some primitives open on pointer or mouse down. */
function press(el: HTMLElement): void {
  const init = { bubbles: true, cancelable: true, composed: true, button: 0 };
  el.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse" }));
  el.dispatchEvent(new MouseEvent("mousedown", init));
  el.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse" }));
  el.dispatchEvent(new MouseEvent("mouseup", init));
  el.click();
}

/** React tracks the value itself, so it has to be set through the native setter. */
function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
}

function pickOption<T extends Element>(options: T[], wanted: string): T {
  const key = clip(wanted, 200).toLowerCase();
  const textOf = (option: T) => clip(option.textContent, 200).toLowerCase();
  const exact = options.filter((option) => textOf(option) === key);
  const matches =
    exact.length > 0 ? exact : options.filter((option) => textOf(option).includes(key));
  if (key && matches.length === 1) return matches[0];
  const available = options.map((option) => `"${clip(option.textContent, 60)}"`).slice(0, 30);
  throw new Error(`Không có lựa chọn "${wanted}". Các lựa chọn: ${available.join(", ")}.`);
}

async function chooseOption(el: HTMLElement, value: string): Promise<void> {
  if (el instanceof HTMLSelectElement) {
    setNativeValue(el, pickOption(Array.from(el.options), value).value);
    return;
  }
  if (el.getAttribute("aria-expanded") !== "true") press(el);
  await wait(SETTLE_MS);
  const options = Array.from(document.querySelectorAll<HTMLElement>("[role=option]")).filter(
    (option) => isVisible(option) && !option.closest(PRIVATE_SELECTOR),
  );
  try {
    const option = pickOption(options, value);
    option.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    press(option);
  } catch (err) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    throw err;
  }
}

async function apply(control: UiControl, value: string): Promise<void> {
  const { el, kind, label } = control;
  if (kind === "input") {
    setNativeValue(el as HTMLInputElement | HTMLTextAreaElement, value);
    if ((el as HTMLInputElement).value !== value) {
      throw new Error(`Ô "${label}" không nhận giá trị "${clip(value, 60)}".`);
    }
  } else if (kind === "select") {
    if (!value) throw new Error(`Cần nêu lựa chọn cho ô "${label}".`);
    await chooseOption(el, value);
  } else if (kind === "toggle" && value) {
    const wantsOn = /^(true|on|1|bật|đang bật|có)$/i.test(value);
    if ((getValue(el, kind) === "đang bật") !== wantsOn) press(el);
  } else {
    press(el);
  }
}

function readPageMessages(): string[] {
  const toasts = `${TOAST_AREA_SELECTOR} :is(${DIALOG_SELECTOR})`;
  return Array.from(document.querySelectorAll(`[role=alert], [role=status], ${toasts}`))
    .filter((el) => isVisible(el) && !el.closest(PRIVATE_SELECTOR))
    .map((el) => clip(el.textContent, 200))
    .filter(Boolean);
}

/** Waits for a running request, then reports what the page itself shows. */
async function describeOutcome(messagesBefore: string[]): Promise<string> {
  const deadline = Date.now() + MAX_WAIT_MS;
  await wait(SETTLE_MS);
  const isBusy = () =>
    Array.from(document.querySelectorAll("button:disabled, [aria-busy=true]")).some(
      (el) =>
        isVisible(el) &&
        !el.closest(PRIVATE_SELECTOR) &&
        /^Đang\s/.test((el.textContent ?? "").trim()),
    );
  while (isBusy() && Date.now() < deadline) await wait(POLL_MS);

  const fresh = readPageMessages().filter((text) => !messagesBefore.includes(text));
  const dialogTitle = getDialogTitle(getOpenDialog());
  return [
    fresh.length > 0 && `Trang báo: ${fresh.join(" / ")}.`,
    dialogTitle && `Đang mở hộp thoại "${dialogTitle}".`,
  ]
    .filter(Boolean)
    .join(" ");
}

export async function runUiControl(control: UiControl, value: string): Promise<string> {
  const before = readPageMessages();
  await apply(control, value);
  const outcome = await describeOutcome(before);
  const verb = control.kind === "button" || control.kind === "tab" ? "Đã bấm" : "Đã đặt";
  return `${verb} "${control.label}". ${outcome}`.trim();
}

/** Fills several fields in one go. Only touches controls that store nothing by themselves. */
export async function fillForm(raw: string): Promise<string> {
  let values: unknown;
  try {
    values = JSON.parse(raw);
  } catch {
    values = null;
  }
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    throw new Error('Cần value dạng JSON {"ui-1": "giá trị"}.');
  }
  const entries = Object.entries(values).map(([id, value]) => {
    const control = findUiControl(id);
    if (!control) throw new Error(`Không còn thấy ô ${id}, hãy đọc lại màn hình.`);
    if (control.verdict.policy !== "auto" || control.kind === "button") {
      throw new Error(`"${control.label}" không điền chung được, hãy thao tác riêng.`);
    }
    return { control, value: String(value) };
  });

  const done: string[] = [];
  const failed: string[] = [];
  for (const { control, value } of entries) {
    try {
      if (!control.el.isConnected) throw new Error("ô này đã thay đổi, hãy đọc lại màn hình.");
      await apply(control, value);
      done.push(control.label);
    } catch (err) {
      failed.push(`${control.label}: ${err instanceof Error ? err.message : "lỗi"}`);
    }
  }
  if (done.length === 0) throw new Error(failed.join("; ") || "Không có ô nào để điền.");
  await wait(SETTLE_MS);
  return [
    `Đã điền ${done.length} ô: ${done.join(", ")}. Chưa lưu.`,
    failed.length > 0 && `Chưa điền được: ${failed.join("; ")}`,
  ]
    .filter(Boolean)
    .join(" ");
}
