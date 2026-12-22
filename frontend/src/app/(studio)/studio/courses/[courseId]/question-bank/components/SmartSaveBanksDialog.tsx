"use client";

import React, { useId, useMemo, useState } from "react";
import { CheckCircle2, FolderPlus, Layers, RotateCcw, Save, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { QuestionBank } from "@/gen/assessment/v1/assessment_pb";
import type { BulkQuestionPayload } from "@/lib/queries/useAssessmentQueries";

type BankCategoryValue = "PRACTICE" | "MODULE_EXAM" | "FINAL_EXAM";
type SaveMode = "SINGLE" | "SPLIT_BY_TOPIC";
type GroupSaveStatus = "IDLE" | "SAVING" | "SAVED" | "ERROR";

interface TopicGroupPlan {
  topicKey: string;
  questions: BulkQuestionPayload[];
  enabled: boolean;
  targetMode: "CREATE_NEW" | "EXISTING";
  existingBankId: string;
  newBankTitle: string;
  newBankCategory: BankCategoryValue;
  status: GroupSaveStatus;
  errorMessage?: string;
}

interface SmartSaveBanksDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  banks: QuestionBank[];
  defaultBankId: string;
  selectedQuestions: BulkQuestionPayload[];
  onCreateBank: (params: {
    title: string;
    category: BankCategoryValue;
    description: string;
  }) => Promise<QuestionBank>;
  onBulkSaveToBank: (bankId: string, questions: BulkQuestionPayload[]) => Promise<number>;
  onAllComplete: (totalSaved: number, bankCount: number) => void;
}

const MAX_BULK_BATCH = 200;

function normalizeName(raw: string): string {
  return (raw || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function guessBankCategory(label: string): BankCategoryValue {
  const lower = normalizeName(label);
  if (/(cuối khóa|cuoi khoa|final|tổng kết|tong ket|thi hết môn)/.test(lower)) {
    return "FINAL_EXAM";
  }
  if (/(tuần|tuan|chương|chuong|module|unit|chapter|kiểm tra|kiem tra|giữa kỳ)/.test(lower)) {
    return "MODULE_EXAM";
  }
  return "PRACTICE";
}

function buildInitialGroupPlans(
  questions: BulkQuestionPayload[],
  banks: QuestionBank[],
): TopicGroupPlan[] {
  const byTopic = new Map<string, BulkQuestionPayload[]>();
  for (const q of questions) {
    const key = q.topic.trim() || "Tổng quan";
    const list = byTopic.get(key) ?? [];
    list.push(q);
    byTopic.set(key, list);
  }

  return Array.from(byTopic.entries()).map(([topicKey, items]) => {
    const normTopic = normalizeName(topicKey);
    const matchedBank = banks.find((b) => {
      const normBank = normalizeName(b.title);
      return (
        normBank === normTopic ||
        (normTopic.length >= 5 && (normBank.includes(normTopic) || normTopic.includes(normBank)))
      );
    });

    return {
      topicKey,
      questions: items,
      enabled: true,
      targetMode: matchedBank ? "EXISTING" : "CREATE_NEW",
      existingBankId: matchedBank?.id ?? banks[0]?.id ?? "",
      newBankTitle: topicKey,
      newBankCategory: guessBankCategory(topicKey),
      status: "IDLE",
    };
  });
}

export function SmartSaveBanksDialog({
  open,
  onOpenChange,
  banks,
  defaultBankId,
  selectedQuestions,
  onCreateBank,
  onBulkSaveToBank,
  onAllComplete,
}: SmartSaveBanksDialogProps) {
  const initialPlans = useMemo(
    () => buildInitialGroupPlans(selectedQuestions, banks),
    [selectedQuestions, banks],
  );
  const hasMultipleTopics = initialPlans.length >= 2;

  const [saveMode, setSaveMode] = useState<SaveMode>(
    hasMultipleTopics ? "SPLIT_BY_TOPIC" : "SINGLE",
  );
  const [singleTargetMode, setSingleTargetMode] = useState<"EXISTING" | "CREATE_NEW">(
    defaultBankId || banks[0]?.id ? "EXISTING" : "CREATE_NEW",
  );
  const [singleBankId, setSingleBankId] = useState<string>(defaultBankId || banks[0]?.id || "");
  const [singleNewTitle, setSingleNewTitle] = useState<string>(
    initialPlans[0]?.topicKey || "Bộ câu hỏi nhập từ AI",
  );
  const [singleNewCategory, setSingleNewCategory] = useState<BankCategoryValue>(
    guessBankCategory(initialPlans[0]?.topicKey || ""),
  );

  const fieldPrefix = useId();
  const [groupPlans, setGroupPlans] = useState<TopicGroupPlan[]>(initialPlans);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [singleError, setSingleError] = useState<string | null>(null);

  // Sync plans cleanly when dialog opens and clear signature when closed
  const [lastOpenSignature, setLastOpenSignature] = useState<string>("");
  const currentSignature = open
    ? `${selectedQuestions.length}:${initialPlans.map((p) => `${p.topicKey}=${p.questions.length}`).join("|")}`
    : "";
  if (!open && lastOpenSignature !== "") {
    setLastOpenSignature("");
  } else if (open && currentSignature !== lastOpenSignature) {
    setLastOpenSignature(currentSignature);
    setGroupPlans(initialPlans);
    setSaveMode(initialPlans.length >= 2 ? "SPLIT_BY_TOPIC" : "SINGLE");
    setSingleBankId(defaultBankId || banks[0]?.id || "");
    setSingleTargetMode(defaultBankId || banks[0]?.id ? "EXISTING" : "CREATE_NEW");
    setSingleNewTitle(initialPlans[0]?.topicKey || "Bộ câu hỏi nhập từ AI");
    setSingleNewCategory(guessBankCategory(initialPlans[0]?.topicKey || ""));
    setSingleError(null);
  }

  const enabledGroups = groupPlans.filter((g) => g.enabled);
  const totalSplitQuestions = enabledGroups.reduce((sum, g) => sum + g.questions.length, 0);

  const saveBatches = async (bankId: string, questions: BulkQuestionPayload[]) => {
    let saved = 0;
    for (let i = 0; i < questions.length; i += MAX_BULK_BATCH) {
      saved += await onBulkSaveToBank(bankId, questions.slice(i, i + MAX_BULK_BATCH));
    }
    return saved;
  };

  const handleConfirmSingle = async () => {
    setIsSaving(true);
    setSingleError(null);
    try {
      let bankId = singleBankId;
      if (singleTargetMode === "CREATE_NEW") {
        if (!singleNewTitle.trim()) {
          throw new Error("Vui lòng nhập tên bộ câu hỏi mới.");
        }
        const created = await onCreateBank({
          title: singleNewTitle.trim(),
          category: singleNewCategory,
          description: "Tạo tự động từ công cụ AI Import câu hỏi",
        });
        bankId = created.id;
        // Persist created bank immediately so retrying a failed batch never creates duplicates
        setSingleTargetMode("EXISTING");
        setSingleBankId(created.id);
      }
      if (!bankId) {
        throw new Error("Vui lòng chọn bộ câu hỏi đích.");
      }
      const saved = await saveBatches(bankId, selectedQuestions);
      onAllComplete(saved, 1);
    } catch (err) {
      setSingleError(err instanceof Error ? err.message : "Lưu câu hỏi thất bại.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmSplit = async () => {
    const pendingGroups = groupPlans.filter((g) => g.enabled && g.status !== "SAVED");
    if (pendingGroups.length === 0) return;

    setIsSaving(true);
    let totalSaved = 0;
    let savedBankCount = 0;
    let hasAnyFailure = false;

    for (const group of pendingGroups) {
      setGroupPlans((prev) =>
        prev.map((g) =>
          g.topicKey === group.topicKey ? { ...g, status: "SAVING", errorMessage: undefined } : g,
        ),
      );

      try {
        let bankId = group.existingBankId;
        if (group.targetMode === "CREATE_NEW") {
          const title = group.newBankTitle.trim() || group.topicKey;
          const created = await onCreateBank({
            title,
            category: group.newBankCategory,
            description: `Tách tự động từ nhóm "${group.topicKey}" (AI Import)`,
          });
          bankId = created.id;
          // Persist created bank immediately so retrying a failed save never creates duplicate banks
          setGroupPlans((prev) =>
            prev.map((g) =>
              g.topicKey === group.topicKey
                ? { ...g, targetMode: "EXISTING", existingBankId: created.id }
                : g,
            ),
          );
        }
        if (!bankId) {
          throw new Error("Chưa chọn bộ câu hỏi đích.");
        }

        const saved = await saveBatches(bankId, group.questions);
        totalSaved += saved;
        savedBankCount += 1;

        setGroupPlans((prev) =>
          prev.map((g) =>
            g.topicKey === group.topicKey
              ? { ...g, status: "SAVED", existingBankId: bankId, errorMessage: undefined }
              : g,
          ),
        );
      } catch (err) {
        hasAnyFailure = true;
        const msg = err instanceof Error ? err.message : "Lưu nhóm câu hỏi thất bại.";
        setGroupPlans((prev) =>
          prev.map((g) =>
            g.topicKey === group.topicKey ? { ...g, status: "ERROR", errorMessage: msg } : g,
          ),
        );
      }
    }

    setIsSaving(false);
    if (!hasAnyFailure) {
      onAllComplete(totalSaved, savedBankCount);
    }
  };

  const renderBankTitle = (bankId: string) =>
    banks.find((b) => b.id === bankId)?.title ?? "Chọn bộ câu hỏi…";
  const renderCategory = (category: string) =>
    category === "MODULE_EXAM"
      ? "Bài thi Tuần"
      : category === "FINAL_EXAM"
        ? "Thi Cuối khóa"
        : "Luyện tập";

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !isSaving && onOpenChange(nextOpen)}>
      <Dialog.Content size="xl">
        <Dialog.Header>
          <Dialog.Title className="flex items-center gap-2">
            <Layers aria-hidden="true" className="size-5 text-primary" />
            <span>Lưu {selectedQuestions.length} câu hỏi</span>
          </Dialog.Title>
          <Dialog.Description>
            {hasMultipleTopics
              ? `Các câu hỏi thuộc ${initialPlans.length} chủ đề. Bạn có thể lưu chung một bộ hoặc tách mỗi chủ đề thành một bộ.`
              : "Chọn bộ câu hỏi có sẵn hoặc tạo bộ câu hỏi mới để lưu các câu hỏi đã duyệt."}
          </Dialog.Description>
        </Dialog.Header>

        <div className="space-y-4 my-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant={saveMode === "SINGLE" ? "filled" : "outlined"}
              onClick={() => setSaveMode("SINGLE")}
              disabled={isSaving}
              className="justify-start h-auto py-3 px-4 rounded-xl text-left flex-col items-start gap-0.5"
            >
              <span className="text-sm font-semibold">Lưu chung một bộ</span>
              <span className="text-xs opacity-80 font-normal">
                Cả {selectedQuestions.length} câu vào cùng một bộ câu hỏi
              </span>
            </Button>

            <Button
              type="button"
              variant={saveMode === "SPLIT_BY_TOPIC" ? "filled" : "outlined"}
              onClick={() => setSaveMode("SPLIT_BY_TOPIC")}
              disabled={isSaving}
              className="justify-start h-auto py-3 px-4 rounded-xl text-left flex-col items-start gap-0.5"
            >
              <span className="text-sm font-semibold">
                Tách theo chủ đề ({initialPlans.length} bộ)
              </span>
              <span className="text-xs opacity-80 font-normal">
                Mỗi chủ đề là một bộ, tự ghép với bộ trùng tên
              </span>
            </Button>
          </div>

          {saveMode === "SINGLE" ? (
            <div className="p-4 rounded-2xl bg-card border border-border space-y-4">
              {singleError && (
                <p className="text-xs font-semibold text-destructive bg-destructive/10 px-3 py-2 rounded-xl">
                  {singleError}
                </p>
              )}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={singleTargetMode === "EXISTING" ? "filled" : "outlined"}
                  disabled={banks.length === 0 || isSaving}
                  onClick={() => setSingleTargetMode("EXISTING")}
                  className="rounded-xl text-xs font-bold"
                >
                  Bộ có sẵn ({banks.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={singleTargetMode === "CREATE_NEW" ? "filled" : "outlined"}
                  disabled={isSaving}
                  onClick={() => setSingleTargetMode("CREATE_NEW")}
                  className="rounded-xl text-xs font-bold gap-1"
                >
                  <FolderPlus aria-hidden="true" className="size-3.5" />
                  Tạo bộ mới
                </Button>
              </div>

              {singleTargetMode === "EXISTING" ? (
                <div className="space-y-1.5">
                  <span
                    id={`${fieldPrefix}-single-bank-lbl`}
                    className="block text-xs font-bold text-foreground"
                  >
                    Lưu vào bộ
                  </span>
                  <Select.Root value={singleBankId} onValueChange={(v) => setSingleBankId(v ?? "")}>
                    <Select.Trigger aria-labelledby={`${fieldPrefix}-single-bank-lbl`}>
                      <Select.Value placeholder="Chọn bộ câu hỏi…">{renderBankTitle}</Select.Value>
                    </Select.Trigger>
                    <Select.Content>
                      {banks.map((b) => (
                        <Select.Item key={b.id} value={b.id}>
                          {b.title} ({b.questions.length} câu hiện có)
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select.Root>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7 space-y-1.5">
                    <label
                      htmlFor={`${fieldPrefix}-single-title`}
                      className="block text-xs font-bold text-foreground"
                    >
                      Tên bộ câu hỏi mới
                    </label>
                    <Input
                      id={`${fieldPrefix}-single-title`}
                      value={singleNewTitle}
                      onChange={(e) => setSingleNewTitle(e.target.value)}
                      placeholder="VD: Đề kiểm tra Chương 1"
                    />
                  </div>
                  <div className="sm:col-span-5 space-y-1.5">
                    <span
                      id={`${fieldPrefix}-single-cat-lbl`}
                      className="block text-xs font-bold text-foreground"
                    >
                      Phân loại
                    </span>
                    <Select.Root
                      value={singleNewCategory}
                      onValueChange={(v) => {
                        if (v) setSingleNewCategory(v as BankCategoryValue);
                      }}
                    >
                      <Select.Trigger aria-labelledby={`${fieldPrefix}-single-cat-lbl`}>
                        <Select.Value>{renderCategory}</Select.Value>
                      </Select.Trigger>
                      <Select.Content>
                        <Select.Item value="PRACTICE">Luyện tập</Select.Item>
                        <Select.Item value="MODULE_EXAM">Bài thi Tuần</Select.Item>
                        <Select.Item value="FINAL_EXAM">Thi Cuối khóa</Select.Item>
                      </Select.Content>
                    </Select.Root>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="max-h-[45vh] overflow-y-auto rounded-2xl border border-border bg-card divide-y divide-border">
              {groupPlans.map((plan) => (
                <div key={plan.topicKey} className="p-3.5 flex flex-col gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        checked={plan.enabled}
                        disabled={isSaving || plan.status === "SAVED"}
                        onCheckedChange={(checked) =>
                          setGroupPlans((prev) =>
                            prev.map((g) =>
                              g.topicKey === plan.topicKey
                                ? { ...g, enabled: Boolean(checked) }
                                : g,
                            ),
                          )
                        }
                        aria-label={`Chọn nhóm ${plan.topicKey}`}
                      />
                      <span className="font-extrabold text-foreground">{plan.topicKey}</span>
                      <Badge variant="muted" size="sm">
                        {plan.questions.length} câu
                      </Badge>
                    </div>

                    <div className="flex items-center gap-2">
                      {plan.status === "SAVED" && (
                        <Badge variant="success" size="sm" className="gap-1">
                          <CheckCircle2 aria-hidden="true" className="size-3" />
                          Đã lưu
                        </Badge>
                      )}
                      {plan.status === "SAVING" && (
                        <Badge variant="primary" size="sm">
                          Đang lưu…
                        </Badge>
                      )}
                      {plan.status === "ERROR" && (
                        <Badge variant="destructive" size="sm" className="gap-1">
                          <XCircle aria-hidden="true" className="size-3" />
                          Lỗi
                        </Badge>
                      )}
                    </div>
                  </div>

                  {plan.errorMessage && (
                    <p className="text-xs font-semibold text-destructive">• {plan.errorMessage}</p>
                  )}

                  {plan.enabled && plan.status !== "SAVED" && (
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pl-7">
                      <div className="sm:col-span-4">
                        <Select.Root
                          value={plan.targetMode}
                          onValueChange={(v) => {
                            if (!v) return;
                            setGroupPlans((prev) =>
                              prev.map((g) =>
                                g.topicKey === plan.topicKey
                                  ? { ...g, targetMode: v as "CREATE_NEW" | "EXISTING" }
                                  : g,
                              ),
                            );
                          }}
                        >
                          <Select.Trigger className="py-1.5 text-xs">
                            <Select.Value>
                              {(mode: string) =>
                                mode === "EXISTING" ? "Gộp vào bộ có sẵn" : "Tạo bộ mới"
                              }
                            </Select.Value>
                          </Select.Trigger>
                          <Select.Content>
                            <Select.Item value="CREATE_NEW">Tạo bộ mới</Select.Item>
                            {banks.length > 0 && (
                              <Select.Item value="EXISTING">Gộp vào bộ có sẵn</Select.Item>
                            )}
                          </Select.Content>
                        </Select.Root>
                      </div>

                      {plan.targetMode === "CREATE_NEW" ? (
                        <>
                          <div className="sm:col-span-5">
                            <Input
                              value={plan.newBankTitle}
                              onChange={(e) =>
                                setGroupPlans((prev) =>
                                  prev.map((g) =>
                                    g.topicKey === plan.topicKey
                                      ? { ...g, newBankTitle: e.target.value }
                                      : g,
                                  ),
                                )
                              }
                              placeholder="Tên bộ câu hỏi mới…"
                              className="py-1.5 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <Select.Root
                              value={plan.newBankCategory}
                              onValueChange={(v) => {
                                if (!v) return;
                                setGroupPlans((prev) =>
                                  prev.map((g) =>
                                    g.topicKey === plan.topicKey
                                      ? { ...g, newBankCategory: v as BankCategoryValue }
                                      : g,
                                  ),
                                );
                              }}
                            >
                              <Select.Trigger className="py-1.5 text-xs">
                                <Select.Value>{renderCategory}</Select.Value>
                              </Select.Trigger>
                              <Select.Content>
                                <Select.Item value="PRACTICE">Luyện tập</Select.Item>
                                <Select.Item value="MODULE_EXAM">Bài thi Tuần</Select.Item>
                                <Select.Item value="FINAL_EXAM">Cuối khóa</Select.Item>
                              </Select.Content>
                            </Select.Root>
                          </div>
                        </>
                      ) : (
                        <div className="sm:col-span-8">
                          <Select.Root
                            value={plan.existingBankId}
                            onValueChange={(v) =>
                              setGroupPlans((prev) =>
                                prev.map((g) =>
                                  g.topicKey === plan.topicKey
                                    ? { ...g, existingBankId: v ?? "" }
                                    : g,
                                ),
                              )
                            }
                          >
                            <Select.Trigger className="py-1.5 text-xs">
                              <Select.Value placeholder="Chọn bộ có sẵn…">
                                {renderBankTitle}
                              </Select.Value>
                            </Select.Trigger>
                            <Select.Content>
                              {banks.map((b) => (
                                <Select.Item key={b.id} value={b.id}>
                                  {b.title} ({b.questions.length} câu)
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select.Root>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <Dialog.Footer>
          <Button
            type="button"
            variant="text"
            size="sm"
            disabled={isSaving}
            onClick={() => onOpenChange(false)}
            className="rounded-xl text-xs font-bold"
          >
            Hủy
          </Button>
          {saveMode === "SINGLE" ? (
            <Button
              type="button"
              variant="filled"
              size="sm"
              disabled={isSaving || selectedQuestions.length === 0}
              onClick={() => void handleConfirmSingle()}
              className="rounded-xl text-xs font-bold shadow-md gap-1.5"
            >
              <Save aria-hidden="true" className="size-3.5" />
              <span>{isSaving ? "Đang lưu…" : `Lưu ${selectedQuestions.length} câu hỏi`}</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="filled"
              size="sm"
              disabled={isSaving || totalSplitQuestions === 0}
              onClick={() => void handleConfirmSplit()}
              className="rounded-xl text-xs font-bold shadow-md gap-1.5"
            >
              {groupPlans.some((g) => g.status === "ERROR") ? (
                <RotateCcw aria-hidden="true" className="size-3.5" />
              ) : (
                <Save aria-hidden="true" className="size-3.5" />
              )}
              <span>
                {isSaving
                  ? "Đang phân bổ & lưu..."
                  : groupPlans.some((g) => g.status === "ERROR")
                    ? "Thử lại các bộ bị lỗi"
                    : `Lưu ${totalSplitQuestions} câu vào ${enabledGroups.length} bộ`}
              </span>
            </Button>
          )}
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog>
  );
}
