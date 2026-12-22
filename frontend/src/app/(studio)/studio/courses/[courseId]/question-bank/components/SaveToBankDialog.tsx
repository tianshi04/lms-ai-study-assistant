"use client";

import React, { useId, useState } from "react";
import { Save } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { QuestionBank } from "@/gen/assessment/v1/assessment_pb";
import { mapConnectError } from "@/lib/connect_error_mapper";
import type { BulkQuestionPayload } from "@/lib/queries/useAssessmentQueries";

const MAX_BULK_BATCH = 200;

const BANK_CATEGORY_LABELS = {
  PRACTICE: "Luyện tập",
  MODULE_EXAM: "Bài thi Tuần",
  FINAL_EXAM: "Thi Cuối khóa",
} as const;
type BankCategoryValue = keyof typeof BANK_CATEGORY_LABELS;

interface SaveToBankFormProps {
  banks: QuestionBank[];
  defaultBankId: string;
  defaultNewTitle: string;
  questions: BulkQuestionPayload[];
  isSaving: boolean;
  onSavingChange: (isSaving: boolean) => void;
  onCancel: () => void;
  onCreateBank: (params: {
    title: string;
    category: BankCategoryValue;
    description: string;
  }) => Promise<QuestionBank>;
  onSaveBatch: (bankId: string, questions: BulkQuestionPayload[]) => Promise<unknown>;
  onComplete: (bankTitle: string) => void;
}

function SaveToBankForm({
  banks,
  defaultBankId,
  defaultNewTitle,
  questions,
  isSaving,
  onSavingChange,
  onCancel,
  onCreateBank,
  onSaveBatch,
  onComplete,
}: SaveToBankFormProps) {
  const fieldPrefix = useId();
  const [target, setTarget] = useState<"EXISTING" | "NEW">(banks.length > 0 ? "EXISTING" : "NEW");
  const [bankId, setBankId] = useState(defaultBankId || banks[0]?.id || "");
  const [newTitle, setNewTitle] = useState(defaultNewTitle);
  const [newCategory, setNewCategory] = useState<BankCategoryValue>("PRACTICE");
  const [savedCount, setSavedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const canSave = target === "EXISTING" ? Boolean(bankId) : Boolean(newTitle.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    onSavingChange(true);
    setError(null);
    try {
      let targetId = bankId;
      let targetTitle = banks.find((b) => b.id === bankId)?.title ?? newTitle.trim();
      if (target === "NEW") {
        const created = await onCreateBank({
          title: newTitle.trim(),
          category: newCategory,
          description: "Tạo từ công cụ nhập câu hỏi bằng AI",
        });
        targetId = created.id;
        targetTitle = created.title;
        // Switch to the created bank so a retry never creates it twice
        setBankId(created.id);
        setTarget("EXISTING");
      }
      // Resume after the last saved batch so a retry never saves a question twice
      for (let i = savedCount; i < questions.length; i += MAX_BULK_BATCH) {
        const batch = questions.slice(i, i + MAX_BULK_BATCH);
        await onSaveBatch(targetId, batch);
        setSavedCount(i + batch.length);
      }
      onComplete(targetTitle);
    } catch (err) {
      setError(mapConnectError(err, "Chưa lưu được câu hỏi. Vui lòng thử lại."));
    } finally {
      onSavingChange(false);
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)}>
      <Dialog.Header>
        <Dialog.Title>Lưu {questions.length} câu hỏi</Dialog.Title>
        <Dialog.Description>Chọn bộ câu hỏi để thêm các câu này vào.</Dialog.Description>
      </Dialog.Header>

      <div className="my-5 space-y-4">
        {banks.length > 0 && (
          <div className="flex gap-2">
            <Button
              type="button"
              variant={target === "EXISTING" ? "tonal" : "outlined"}
              aria-pressed={target === "EXISTING"}
              disabled={isSaving}
              onClick={() => setTarget("EXISTING")}
            >
              Bộ có sẵn
            </Button>
            <Button
              type="button"
              variant={target === "NEW" ? "tonal" : "outlined"}
              aria-pressed={target === "NEW"}
              disabled={isSaving || savedCount > 0}
              onClick={() => setTarget("NEW")}
            >
              Tạo bộ mới
            </Button>
          </div>
        )}

        {target === "EXISTING" ? (
          <div className="space-y-1.5">
            <span id={`${fieldPrefix}-bank`} className="block text-sm font-medium">
              Bộ câu hỏi
            </span>
            <Select.Root
              value={bankId}
              disabled={isSaving || savedCount > 0}
              onValueChange={(value) => setBankId(value ?? "")}
            >
              <Select.Trigger aria-labelledby={`${fieldPrefix}-bank`}>
                <Select.Value>
                  {(id: string) => banks.find((b) => b.id === id)?.title ?? "Chọn bộ câu hỏi…"}
                </Select.Value>
              </Select.Trigger>
              <Select.Content>
                {banks.map((bank) => (
                  <Select.Item key={bank.id} value={bank.id}>
                    {bank.title} ({bank.questions.length} câu)
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={`${fieldPrefix}-title`} className="block text-sm font-medium">
                Tên bộ câu hỏi
              </label>
              <Input
                id={`${fieldPrefix}-title`}
                value={newTitle}
                disabled={isSaving}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ví dụ: Đề kiểm tra Chương 1"
              />
            </div>
            <div className="space-y-1.5">
              <span id={`${fieldPrefix}-category`} className="block text-sm font-medium">
                Phân loại
              </span>
              <Select.Root
                value={newCategory}
                disabled={isSaving}
                onValueChange={(value) => {
                  if (value) setNewCategory(value as BankCategoryValue);
                }}
              >
                <Select.Trigger aria-labelledby={`${fieldPrefix}-category`}>
                  <Select.Value>{BANK_CATEGORY_LABELS[newCategory]}</Select.Value>
                </Select.Trigger>
                <Select.Content>
                  {Object.entries(BANK_CATEGORY_LABELS).map(([value, label]) => (
                    <Select.Item key={value} value={value}>
                      {label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
      </div>

      <Dialog.Footer>
        <Button type="button" variant="text" disabled={isSaving} onClick={onCancel}>
          Hủy
        </Button>
        <Button type="submit" variant="filled" disabled={isSaving || !canSave}>
          <Save aria-hidden="true" />
          {isSaving ? "Đang lưu…" : error ? "Thử lại" : `Lưu ${questions.length} câu hỏi`}
        </Button>
      </Dialog.Footer>
    </form>
  );
}

interface SaveToBankDialogProps extends Omit<
  SaveToBankFormProps,
  "isSaving" | "onSavingChange" | "onCancel"
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The form lives inside the dialog content, so every opening starts from fresh defaults. */
export function SaveToBankDialog({ open, onOpenChange, ...formProps }: SaveToBankDialogProps) {
  const [isSaving, setIsSaving] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !isSaving && onOpenChange(nextOpen)}>
      <Dialog.Content size="md">
        <SaveToBankForm
          {...formProps}
          isSaving={isSaving}
          onSavingChange={setIsSaving}
          onCancel={() => onOpenChange(false)}
        />
      </Dialog.Content>
    </Dialog>
  );
}
