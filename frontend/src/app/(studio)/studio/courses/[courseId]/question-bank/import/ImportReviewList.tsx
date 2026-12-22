"use client";

import React from "react";
import { AlertTriangle, Check, Pencil, Trash2, XCircle } from "lucide-react";

import { Checkbox } from "@/components/ui/Checkbox";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/utils";
import type { QuestionDraftItem } from "@/lib/ai/question_import_schema";

export type DraftStatus = "ERROR" | "WARNING" | "VALID";

export function getDraftStatus(draft: QuestionDraftItem): DraftStatus {
  if (draft.validationErrors.length > 0) return "ERROR";
  if (draft.warnings.length > 0 || draft.confidence === "LOW" || draft.duplicateWarning) {
    return "WARNING";
  }
  return "VALID";
}

function getQuestionTypeLabel(type: string): string {
  switch (type) {
    case "MULTIPLE_CHOICE":
      return "Nhiều đáp án";
    case "TRUE_FALSE":
      return "Đúng / Sai";
    case "FILL_IN_BLANK":
      return "Điền khuyết";
    default:
      return "Một đáp án";
  }
}

export function getDifficultyLabel(difficulty: string): string {
  switch (difficulty) {
    case "EASY":
      return "Dễ";
    case "HARD":
      return "Khó";
    default:
      return "Trung bình";
  }
}

function DraftNotice({ draft, status }: { draft: QuestionDraftItem; status: DraftStatus }) {
  if (status === "VALID") return null;
  const isError = status === "ERROR";
  const messages = isError
    ? draft.validationErrors
    : [...(draft.duplicateWarning ? [draft.duplicateWarning] : []), ...draft.warnings];
  const Icon = isError ? XCircle : AlertTriangle;

  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-sm font-medium",
        isError ? "text-destructive" : "text-warning-text",
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
      <span>{messages.join(" ") || "AI chưa chắc chắn về câu này, bạn nên xem lại."}</span>
    </p>
  );
}

interface ImportReviewListProps {
  items: Array<{ draft: QuestionDraftItem; number: number }>;
  readOnly: boolean;
  onToggle: (tempId: string, selected: boolean) => void;
  onEdit: (tempId: string) => void;
  onDelete: (tempId: string) => void;
}

export function ImportReviewList({
  items,
  readOnly,
  onToggle,
  onEdit,
  onDelete,
}: ImportReviewListProps) {
  return (
    <ul className="divide-y divide-border/70">
      {items.map(({ draft, number }) => {
        const status = getDraftStatus(draft);
        const isFillIn = draft.questionType === "FILL_IN_BLANK";

        return (
          <li
            key={draft.tempId}
            className={cn(
              "flex items-start gap-3 px-4 py-4 sm:px-5",
              status === "ERROR" && "bg-destructive/5",
            )}
          >
            <Checkbox
              className="mt-1"
              checked={draft.selected && status !== "ERROR"}
              disabled={readOnly || status === "ERROR"}
              onCheckedChange={(checked) => onToggle(draft.tempId, Boolean(checked))}
              aria-label={`Lưu câu ${number}`}
            />

            <div className="min-w-0 flex-1 space-y-2.5">
              <p className="text-sm font-semibold text-foreground wrap-anywhere">
                <span className="text-muted-foreground tabular-nums">Câu {number}.</span>{" "}
                {draft.text || "Chưa có nội dung câu hỏi"}
              </p>

              <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                {draft.options.map((option, index) => (
                  <li
                    key={index}
                    className={cn(
                      "flex items-start gap-1.5 text-sm wrap-anywhere",
                      option.isCorrect ? "font-medium text-success" : "text-muted-foreground",
                    )}
                  >
                    {!isFillIn && (
                      <span className="shrink-0">{String.fromCharCode(65 + index)}.</span>
                    )}
                    <span className="min-w-0">{option.optionText}</span>
                    {option.isCorrect && (
                      <>
                        <Check aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
                        <span className="sr-only">Đáp án đúng</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>

              <DraftNotice draft={draft} status={status} />

              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>{getQuestionTypeLabel(draft.questionType)}</span>
                <span>{getDifficultyLabel(draft.difficulty)}</span>
                <span>{draft.topic || "Tổng quan"}</span>
                {draft.sourceRef && <span>Trong tệp: {draft.sourceRef}</span>}
              </p>
            </div>

            {!readOnly && (
              <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                <IconButton
                  type="button"
                  variant="standard"
                  size="sm"
                  aria-label={`Sửa câu ${number}`}
                  onClick={() => onEdit(draft.tempId)}
                >
                  <Pencil aria-hidden="true" className="size-4" />
                </IconButton>
                <IconButton
                  type="button"
                  variant="standard"
                  size="sm"
                  aria-label={`Xóa câu ${number}`}
                  onClick={() => onDelete(draft.tempId)}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </IconButton>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
