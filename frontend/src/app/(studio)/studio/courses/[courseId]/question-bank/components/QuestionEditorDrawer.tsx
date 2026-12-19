"use client";

import React, { useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Save,
  Trash2,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Drawer } from "@/components/ui/Drawer";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import {
  validateQuestionDraft,
  type QuestionDifficultyValue,
  type QuestionTypeValue,
} from "@/lib/ai/question_import_schema";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";

export interface QuestionEditorValue {
  text: string;
  questionType: QuestionTypeValue;
  difficulty: QuestionDifficultyValue;
  topic: string;
  explanation: string;
  options: Array<{ optionText: string; isCorrect: boolean }>;
}

export interface QuestionEditorNavigation {
  currentIndex: number;
  totalCount: number;
  onPrev?: () => void;
  onNext?: () => void;
  nextErrorCount?: number;
  onSaveAndNextError?: (value: QuestionEditorValue) => void;
}

interface QuestionEditorDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  initialValue: QuestionEditorValue;
  warnings?: string[];
  isSubmitting?: boolean;
  submitLabel?: string;
  onSubmit: (value: QuestionEditorValue) => void | Promise<void>;
  navigation?: QuestionEditorNavigation;
  /** When true (e.g. local import drafts), AI page action can immediately apply edits after updating fields. */
  allowAutoApply?: boolean;
}

const QUESTION_TYPE_LABELS: Record<QuestionTypeValue, string> = {
  SINGLE_CHOICE: "Chọn 1 đáp án",
  MULTIPLE_CHOICE: "Chọn nhiều đáp án",
  TRUE_FALSE: "Đúng / Sai",
  FILL_IN_BLANK: "Điền khuyết",
};

const DIFFICULTY_LABELS: Record<QuestionDifficultyValue, string> = {
  EASY: "Dễ (EASY)",
  MEDIUM: "Trung bình (MEDIUM)",
  HARD: "Khó (HARD)",
};

export const EMPTY_QUESTION_VALUE: QuestionEditorValue = {
  text: "",
  questionType: "SINGLE_CHOICE",
  difficulty: "MEDIUM",
  topic: "Tổng quan",
  explanation: "",
  options: [
    { optionText: "", isCorrect: false },
    { optionText: "", isCorrect: false },
    { optionText: "", isCorrect: false },
    { optionText: "", isCorrect: false },
  ],
};

export function QuestionEditorDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  initialValue,
  warnings = [],
  isSubmitting = false,
  submitLabel = "Lưu câu hỏi",
  onSubmit,
  navigation,
  allowAutoApply = false,
}: QuestionEditorDrawerProps) {
  const fieldPrefix = useId();
  const [form, setForm] = useState<QuestionEditorValue>(() => ({
    ...initialValue,
    options:
      initialValue.options.length > 0
        ? initialValue.options.map((o) => ({ ...o }))
        : [
            { optionText: "", isCorrect: false },
            { optionText: "", isCorrect: false },
          ],
  }));

  const validationErrors = useMemo(() => validateQuestionDraft(form), [form]);
  const isValid = validationErrors.length === 0;

  const handleQuestionTypeChange = (nextType: QuestionTypeValue) => {
    setForm((prev) => {
      let nextOptions = prev.options.map((o) => ({ ...o }));
      if (nextType === "TRUE_FALSE") {
        const hasValues = nextOptions.some((o) => o.optionText.trim().length > 0);
        if (!hasValues || nextOptions.length !== 2) {
          nextOptions = [
            { optionText: "Đúng", isCorrect: false },
            { optionText: "Sai", isCorrect: false },
          ];
        }
      } else if (nextType === "SINGLE_CHOICE") {
        let seenCorrect = false;
        nextOptions = nextOptions.map((o) => {
          if (o.isCorrect && !seenCorrect) {
            seenCorrect = true;
            return o;
          }
          return { ...o, isCorrect: false };
        });
      } else if (nextType === "FILL_IN_BLANK") {
        nextOptions = nextOptions
          .filter((o) => o.optionText.trim().length > 0)
          .map((o) => ({ ...o, isCorrect: true }));
        if (nextOptions.length === 0) {
          nextOptions = [{ optionText: "", isCorrect: true }];
        }
      }
      return { ...prev, questionType: nextType, options: nextOptions };
    });
  };

  const handleToggleCorrect = (optIdx: number, checked: boolean) => {
    setForm((prev) => {
      const nextOptions = prev.options.map((opt, idx) => {
        if (prev.questionType === "SINGLE_CHOICE" || prev.questionType === "TRUE_FALSE") {
          return { ...opt, isCorrect: idx === optIdx ? checked : false };
        }
        return idx === optIdx ? { ...opt, isCorrect: checked } : opt;
      });
      return { ...prev, options: nextOptions };
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || isSubmitting) return;
    await onSubmit(form);
  };

  usePageAction({
    id: "navigate-question-drawer",
    label: "Chuyển sang câu hỏi trước hoặc tiếp theo trong ngăn chỉnh sửa đang mở",
    policy: "auto",
    paramsHint: "prev | next",
    enabled: open && Boolean(navigation && (navigation.onPrev || navigation.onNext)),
    run: (value) => {
      const dir = (value ?? "").trim().toLowerCase();
      if (dir === "prev" || dir === "trước" || dir === "truoc") {
        if (!navigation?.onPrev) return "Đang ở câu hỏi đầu tiên, không có câu trước.";
        navigation.onPrev();
        return "Đã chuyển sang câu hỏi trước đó.";
      }
      if (!navigation?.onNext) return "Đang ở câu hỏi cuối cùng, không có câu tiếp theo.";
      navigation.onNext();
      return "Đã chuyển sang câu hỏi tiếp theo.";
    },
  });

  usePageAction({
    id: "update-open-question",
    label: allowAutoApply
      ? "Cập nhật nội dung, đáp án đúng, giải thích hoặc phân loại cho câu hỏi đang mở trên ngăn chỉnh sửa"
      : "Điền sẵn nội dung, đáp án đúng hoặc giải thích vào biểu mẫu câu hỏi đang mở",
    policy: "auto",
    paramsHint:
      "JSON fields: text, questionType (SINGLE_CHOICE|MULTIPLE_CHOICE|TRUE_FALSE|FILL_IN_BLANK), difficulty (EASY|MEDIUM|HARD), topic, explanation, optionA..optionF, correctOptions (vd: 'B' hoặc 'A,C'), apply ('true' | 'next-error' | 'false')",
    enabled: open && !isSubmitting,
    run: async (value) => {
      const parsed = parsePageActionPayload(value);
      const fields = parsed.fields;
      const editableKeys = [
        "text",
        "topic",
        "explanation",
        "difficulty",
        "questionType",
        "optionA",
        "optionB",
        "optionC",
        "optionD",
        "optionE",
        "optionF",
        "correctOptions",
      ];
      const hasAnyEdit = editableKeys.some((k) => fields[k] !== undefined);
      if (!hasAnyEdit) {
        return "Không nhận được trường hợp lệ để cập nhật. Hãy truyền JSON có các khóa như explanation, text, correctOptions, difficulty, topic.";
      }

      const next: QuestionEditorValue = {
        ...form,
        options: form.options.map((o) => ({ ...o })),
      };

      if (fields.text?.trim()) next.text = fields.text.trim();
      if (fields.topic?.trim()) next.topic = fields.topic.trim();
      if (fields.explanation !== undefined) next.explanation = fields.explanation.trim();

      const rawDiff = fields.difficulty?.trim().toUpperCase();
      if (rawDiff === "EASY" || rawDiff === "MEDIUM" || rawDiff === "HARD") {
        next.difficulty = rawDiff;
      }

      const rawType = fields.questionType?.trim().toUpperCase();
      if (
        rawType === "SINGLE_CHOICE" ||
        rawType === "MULTIPLE_CHOICE" ||
        rawType === "TRUE_FALSE" ||
        rawType === "FILL_IN_BLANK"
      ) {
        next.questionType = rawType;
      }

      const letterKeys = ["optionA", "optionB", "optionC", "optionD", "optionE", "optionF"];
      letterKeys.forEach((key, idx) => {
        if (fields[key] !== undefined) {
          while (next.options.length <= idx) {
            next.options.push({ optionText: "", isCorrect: false });
          }
          next.options[idx] = { ...next.options[idx], optionText: fields[key].trim() };
        }
      });

      if (fields.correctOptions !== undefined) {
        const targets = fields.correctOptions
          .split(/[,;/|]+/)
          .map((t) => t.trim().toUpperCase())
          .filter(Boolean);
        const letterToIdx: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 };
        next.options = next.options.map((opt, idx) => {
          const optUpper = opt.optionText.trim().toUpperCase();
          const matched = targets.some((t) =>
            t in letterToIdx ? letterToIdx[t] === idx : optUpper === t,
          );
          return { ...opt, isCorrect: matched };
        });
      }

      setForm(next);

      const nextErrors = validateQuestionDraft(next);
      const applyMode = (fields.apply ?? (allowAutoApply ? "true" : "false")).trim().toLowerCase();
      if (allowAutoApply && nextErrors.length === 0) {
        if (applyMode === "next-error" && navigation?.onSaveAndNextError) {
          navigation.onSaveAndNextError(next);
          return "Đã áp dụng thay đổi và chuyển sang câu lỗi tiếp theo.";
        }
        if (applyMode === "true") {
          await onSubmit(next);
          return "Đã áp dụng thay đổi vào bản nháp câu hỏi.";
        }
      }

      return nextErrors.length === 0
        ? "Đã cập nhật biểu mẫu câu hỏi trên ngăn chỉnh sửa."
        : `Đã cập nhật biểu mẫu nhưng còn lỗi cần bổ sung: ${nextErrors.join(" ")}`;
    },
  });

  return (
    <Drawer open={open} onOpenChange={onOpenChange} swipeDirection="right">
      <Drawer.Content
        side="right"
        showCloseButton={false}
        className="w-full sm:max-w-xl flex flex-col p-0 overflow-hidden bg-background border-l border-border"
      >
        {/* Sticky Drawer Header */}
        <div className="px-6 py-4 border-b border-border bg-card flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Drawer.Title className="text-base font-extrabold text-foreground truncate">
                {title}
              </Drawer.Title>
              {isValid ? (
                <Badge variant="success" size="sm" className="gap-1">
                  <CheckCircle2 aria-hidden="true" className="size-3" />
                  Hợp lệ
                </Badge>
              ) : (
                <Badge variant="destructive" size="sm" className="gap-1">
                  <XCircle aria-hidden="true" className="size-3" />
                  {validationErrors.length} lỗi
                </Badge>
              )}
            </div>
            {subtitle && (
              <Drawer.Description className="text-xs text-muted-foreground truncate">
                {subtitle}
              </Drawer.Description>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {navigation && (
              <div className="flex items-center gap-1 mr-1 bg-muted/60 rounded-xl p-1 border border-border">
                <IconButton
                  type="button"
                  variant="standard"
                  size="xs"
                  disabled={!navigation.onPrev}
                  onClick={navigation.onPrev}
                  aria-label="Câu hỏi trước"
                >
                  <ChevronLeft aria-hidden="true" className="size-4" />
                </IconButton>
                <span className="text-xs font-bold text-foreground px-1.5 tabular-nums">
                  {navigation.currentIndex + 1}/{navigation.totalCount}
                </span>
                <IconButton
                  type="button"
                  variant="standard"
                  size="xs"
                  disabled={!navigation.onNext}
                  onClick={navigation.onNext}
                  aria-label="Câu hỏi tiếp theo"
                >
                  <ChevronRight aria-hidden="true" className="size-4" />
                </IconButton>
              </div>
            )}
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="rounded-xl text-xs font-bold"
            >
              Đóng
            </Button>
          </div>
        </div>

        {/* Scrollable Body */}
        <form
          id="question-editor-drawer-form"
          onSubmit={handleFormSubmit}
          data-base-ui-swipe-ignore=""
          className="flex-1 overflow-y-auto px-6 py-5 space-y-5"
        >
          {/* Inline Errors & AI Warnings */}
          {(validationErrors.length > 0 || warnings.length > 0) && (
            <div className="space-y-2">
              {validationErrors.map((err, i) => (
                <div
                  key={`err-${i}`}
                  className="flex items-start gap-2 text-xs font-semibold text-destructive bg-destructive/10 border border-destructive/20 px-3.5 py-2.5 rounded-xl"
                >
                  <XCircle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
                  <span>{err}</span>
                </div>
              ))}
              {warnings.map((w, i) => (
                <div
                  key={`warn-${i}`}
                  className="flex items-start gap-2 text-xs font-medium text-warning-text bg-warning/10 border border-warning/25 px-3.5 py-2.5 rounded-xl"
                >
                  <AlertTriangle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Question Stem */}
          <div className="space-y-1.5">
            <label
              htmlFor={`${fieldPrefix}-stem`}
              className="block text-xs font-bold text-foreground"
            >
              Nội dung câu hỏi <span className="text-destructive">*</span>
            </label>
            <Textarea
              id={`${fieldPrefix}-stem`}
              rows={3}
              required
              value={form.text}
              onChange={(e) => setForm((prev) => ({ ...prev, text: e.target.value }))}
              placeholder="Nhập đề bài câu hỏi..."
            />
          </div>

          {/* Type, Difficulty, Topic */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <span
                id={`${fieldPrefix}-type-lbl`}
                className="block text-xs font-bold text-foreground"
              >
                Loại câu hỏi
              </span>
              <Select.Root
                value={form.questionType}
                onValueChange={(v) => {
                  if (v) handleQuestionTypeChange(v as QuestionTypeValue);
                }}
              >
                <Select.Trigger
                  aria-labelledby={`${fieldPrefix}-type-lbl`}
                  className="py-2 text-xs"
                >
                  <Select.Value>{QUESTION_TYPE_LABELS[form.questionType]}</Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="SINGLE_CHOICE">Chọn 1 đáp án</Select.Item>
                  <Select.Item value="MULTIPLE_CHOICE">Chọn nhiều đáp án</Select.Item>
                  <Select.Item value="TRUE_FALSE">Đúng / Sai</Select.Item>
                  <Select.Item value="FILL_IN_BLANK">Điền khuyết</Select.Item>
                </Select.Content>
              </Select.Root>
            </div>

            <div className="space-y-1.5">
              <span
                id={`${fieldPrefix}-diff-lbl`}
                className="block text-xs font-bold text-foreground"
              >
                Độ khó
              </span>
              <Select.Root
                value={form.difficulty}
                onValueChange={(v) => {
                  if (v) setForm((prev) => ({ ...prev, difficulty: v as QuestionDifficultyValue }));
                }}
              >
                <Select.Trigger
                  aria-labelledby={`${fieldPrefix}-diff-lbl`}
                  className="py-2 text-xs"
                >
                  <Select.Value>{DIFFICULTY_LABELS[form.difficulty]}</Select.Value>
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value="EASY">Dễ (EASY)</Select.Item>
                  <Select.Item value="MEDIUM">Trung bình (MEDIUM)</Select.Item>
                  <Select.Item value="HARD">Khó (HARD)</Select.Item>
                </Select.Content>
              </Select.Root>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`${fieldPrefix}-topic`}
                className="block text-xs font-bold text-foreground"
              >
                Chủ đề (Topic)
              </label>
              <Input
                id={`${fieldPrefix}-topic`}
                value={form.topic}
                onChange={(e) => setForm((prev) => ({ ...prev, topic: e.target.value }))}
                placeholder="VD: Chương 1"
                className="py-2 text-xs"
              />
            </div>
          </div>

          {/* Options Editor */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-bold text-foreground">
                {form.questionType === "FILL_IN_BLANK"
                  ? "Các đáp án mẫu chấp nhận"
                  : "Các lựa chọn (Tick ô bên trái để đánh dấu đáp án đúng)"}
              </label>
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    options: [
                      ...prev.options,
                      { optionText: "", isCorrect: prev.questionType === "FILL_IN_BLANK" },
                    ],
                  }))
                }
                className="h-auto py-1 px-2 text-xs font-bold text-primary gap-1"
              >
                <Plus aria-hidden="true" className="size-3.5" />
                Thêm lựa chọn
              </Button>
            </div>

            <div className="space-y-2">
              {form.options.map((opt, idx) => {
                const optionLabel = String.fromCharCode(65 + idx);
                const optCheckId = `${fieldPrefix}-opt-correct-${idx}`;
                return (
                  <div
                    key={idx}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border transition-colors ${
                      opt.isCorrect ? "border-success/50 bg-success/5" : "border-border bg-card"
                    }`}
                  >
                    {form.questionType !== "FILL_IN_BLANK" ? (
                      <label
                        htmlFor={optCheckId}
                        className="inline-flex items-center gap-2 cursor-pointer select-none py-1 px-1.5 -ml-1 rounded-lg hover:bg-muted/60 transition-colors shrink-0"
                        title={`Đánh dấu đáp án ${optionLabel} là đáp án đúng`}
                      >
                        <Checkbox
                          id={optCheckId}
                          checked={opt.isCorrect}
                          onCheckedChange={(checked) => handleToggleCorrect(idx, Boolean(checked))}
                          aria-label={`Đáp án ${optionLabel} đúng`}
                        />
                        <span className="text-xs font-extrabold text-muted-foreground w-5 text-center shrink-0">
                          {optionLabel}.
                        </span>
                      </label>
                    ) : (
                      <span className="text-xs font-extrabold text-muted-foreground w-5 text-center shrink-0">
                        {optionLabel}.
                      </span>
                    )}
                    <Input
                      value={opt.optionText}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          options: prev.options.map((o, i) =>
                            i === idx ? { ...o, optionText: e.target.value } : o,
                          ),
                        }))
                      }
                      placeholder={
                        form.questionType === "FILL_IN_BLANK"
                          ? `Đáp án mẫu ${idx + 1}`
                          : `Nội dung lựa chọn ${optionLabel}`
                      }
                      className="flex-1 border-0 bg-transparent px-1 py-1 text-sm focus-visible:ring-0"
                    />
                    {form.options.length > (form.questionType === "FILL_IN_BLANK" ? 1 : 2) && (
                      <IconButton
                        type="button"
                        variant="standard"
                        size="sm"
                        aria-label="Xóa lựa chọn"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            options: prev.options.filter((_, i) => i !== idx),
                          }))
                        }
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </IconButton>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Explanation */}
          <div className="space-y-1.5">
            <label
              htmlFor={`${fieldPrefix}-explanation`}
              className="block text-xs font-bold text-foreground"
            >
              Giải thích đáp án (Hiển thị cho học viên sau khi nộp bài)
            </label>
            <Textarea
              id={`${fieldPrefix}-explanation`}
              rows={2}
              value={form.explanation}
              onChange={(e) => setForm((prev) => ({ ...prev, explanation: e.target.value }))}
              placeholder="Nhập giải thích ngắn gọn (tùy chọn)..."
            />
          </div>
        </form>

        {/* Sticky Drawer Footer */}
        <div className="px-6 py-4 border-t border-border bg-card flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outlined"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="rounded-xl text-xs font-bold"
          >
            Hủy
          </Button>

          <div className="flex items-center gap-2">
            {navigation?.onSaveAndNextError && (navigation.nextErrorCount ?? 0) > 0 && (
              <Button
                type="button"
                variant="outlined"
                size="sm"
                disabled={!isValid || isSubmitting}
                onClick={() => navigation.onSaveAndNextError?.(form)}
                className="rounded-xl text-xs font-bold border-primary/40 text-primary gap-1"
              >
                <span>Lưu &amp; Sang lỗi tiếp ({navigation.nextErrorCount})</span>
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </Button>
            )}
            <Button
              type="submit"
              form="question-editor-drawer-form"
              variant="filled"
              size="sm"
              disabled={!isValid || isSubmitting}
              className="text-xs font-bold shadow-md gap-1.5"
            >
              <Save aria-hidden="true" className="size-3.5" />
              <span>{isSubmitting ? "Đang lưu…" : submitLabel}</span>
            </Button>
          </div>
        </div>
      </Drawer.Content>
    </Drawer>
  );
}
