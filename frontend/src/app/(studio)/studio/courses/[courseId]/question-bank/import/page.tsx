"use client";

import React, { Suspense, use, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  XCircle,
} from "lucide-react";

import { AlertDialog } from "@/components/ui/AlertDialog";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Chip } from "@/components/ui/Chip";
import { Collapsible } from "@/components/ui/Collapsible";
import { Input } from "@/components/ui/Input";
import { Menu } from "@/components/ui/Menu";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import {
  useBulkAddQuestionsToBankMutation,
  useCreateQuestionBankMutation,
  useExportQuestionsToExcelMutation,
  useParseQuestionDocumentMutation,
  useQuestionBanksQuery,
} from "@/lib/query_hooks";
import {
  annotateContentDuplicates,
  applyAnswerKeyEntries,
  mergeAndDeduplicateChunkItems,
  validateQuestionDraft,
  type AnswerKeyEntry,
  type ExtractionStreamEvent,
  type ParsedBlockInput,
  type QuestionDifficultyValue,
  type QuestionDraftItem,
} from "@/lib/ai/question_import_schema";
import { usePageAction } from "@/lib/ai_page_actions";
import type { ParseQuestionDocumentResponse } from "@/gen/assessment/v1/assessment_pb";
import {
  EMPTY_QUESTION_VALUE,
  QuestionEditorDrawer,
  type QuestionEditorValue,
} from "../components/QuestionEditorDrawer";
import { SmartSaveBanksDialog } from "../components/SmartSaveBanksDialog";
import { getDifficultyLabel, getDraftStatus, ImportReviewList } from "./ImportReviewList";

const DEFAULT_SCOPE_MAX_BLOCKS = 300;

type FilterTab = "ALL" | "VALID" | "WARNING" | "ERROR";
type ConfirmAction = "REPLACE_FILE" | "DELETE_SELECTED";

interface FailedChunkRecord {
  chunkIndex: number;
  label: string;
  error: string;
  blocks: ParsedBlockInput[];
}

function createTempId(chunkIndex: number, idx: number): string {
  return `draft-${chunkIndex}-${idx}-${Math.random().toString(36).slice(2, 8)}`;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function isSavable(draft: QuestionDraftItem): boolean {
  return draft.selected && draft.validationErrors.length === 0;
}

function QuestionImportWorkspace({
  params,
  onSaved,
}: {
  params: Promise<{ courseId: string }>;
  onSaved: () => void;
}) {
  const { courseId } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialBankIdFromQuery = searchParams.get("bankId") || "";
  const toast = useToast();

  // Queries & Mutations
  const { data: banks = [], refetch: refetchBanks } = useQuestionBanksQuery(courseId);
  const parseDocMutation = useParseQuestionDocumentMutation();
  const bulkAddMutation = useBulkAddQuestionsToBankMutation();
  const exportExcelMutation = useExportQuestionsToExcelMutation();
  const createBankMutation = useCreateQuestionBankMutation();

  // File & Parse State
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawFileBytes, setRawFileBytes] = useState<Uint8Array | null>(null);
  const [parsedDoc, setParsedDoc] = useState<ParseQuestionDocumentResponse | null>(null);
  const [selectedSheets, setSelectedSheets] = useState<string[]>([]);
  const [scopeStartBlock, setScopeStartBlock] = useState<number>(1);
  const [scopeEndBlock, setScopeEndBlock] = useState<number>(DEFAULT_SCOPE_MAX_BLOCKS);
  const [saveDialogOpen, setSaveDialogOpen] = useState<boolean>(false);

  // AI Extraction Progress State
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [completedChunks, setCompletedChunks] = useState<number>(0);
  const [failedChunks, setFailedChunks] = useState<FailedChunkRecord[]>([]);
  const [retryingChunkIdx, setRetryingChunkIdx] = useState<number | null>(null);
  const [overlapRemovedCount, setOverlapRemovedCount] = useState<number>(0);

  // Review Table + Drawer + Bulk Actions State
  const [drafts, setDrafts] = useState<QuestionDraftItem[]>([]);
  const [filterTab, setFilterTab] = useState<FilterTab>("ALL");
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [editingTempId, setEditingTempId] = useState<string | null>(null);
  const [bulkTopicInput, setBulkTopicInput] = useState<string>("");
  const [showBulkTopicBar, setShowBulkTopicBar] = useState<boolean>(false);

  const openedFromBank = banks.find((b) => b.id === initialBankIdFromQuery);

  const existingBankTexts = useMemo(
    () => banks.flatMap((bank) => bank.questions.map((q) => q.text)),
    [banks],
  );

  const annotatedDrafts = useMemo(
    () => annotateContentDuplicates(drafts, existingBankTexts),
    [drafts, existingBankTexts],
  );

  const stats = useMemo(() => {
    let valid = 0;
    let warning = 0;
    let error = 0;
    let selectedValid = 0;

    for (const d of annotatedDrafts) {
      const status = getDraftStatus(d);
      if (status === "ERROR") error += 1;
      else if (status === "WARNING") warning += 1;
      else valid += 1;

      if (d.selected) {
        if (status !== "ERROR") selectedValid += 1;
      }
    }
    return {
      total: annotatedDrafts.length,
      valid,
      warning,
      error,
      selectedValid,
    };
  }, [annotatedDrafts]);

  const filteredDrafts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return annotatedDrafts
      .map((draft, index) => ({ draft, number: index + 1 }))
      .filter(({ draft: d }) => {
        if (filterTab !== "ALL" && getDraftStatus(d) !== filterTab) return false;
        if (!q) return true;
        const hay =
          `${d.text} ${d.topic} ${d.explanation} ${d.options.map((o) => o.optionText).join(" ")}`.toLowerCase();
        return hay.includes(q);
      });
  }, [annotatedDrafts, filterTab, searchQuery]);

  // Active drawer item & sequential navigation
  const activeDrawerIdx = useMemo(
    () => (editingTempId ? annotatedDrafts.findIndex((d) => d.tempId === editingTempId) : -1),
    [annotatedDrafts, editingTempId],
  );
  const activeDrawerItem = activeDrawerIdx >= 0 ? annotatedDrafts[activeDrawerIdx] : null;

  const remainingOtherErrors = useMemo(
    () =>
      annotatedDrafts.filter((d) => d.tempId !== editingTempId && d.validationErrors.length > 0),
    [annotatedDrafts, editingTempId],
  );

  // Page Actions for Studio AI Assistant (UI-first: opens real Drawer/Filters without bespoke tools)
  usePageAction({
    id: "filter-import-drafts",
    label: "Lọc danh sách câu hỏi vừa trích xuất theo trạng thái (ALL, VALID, WARNING, ERROR)",
    policy: "auto",
    paramsHint: "ALL | VALID | WARNING | ERROR",
    enabled: annotatedDrafts.length > 0,
    run: (value) => {
      const normalized = (value ?? "").trim().toUpperCase();
      const map: Record<string, FilterTab> = {
        ALL: "ALL",
        "TẤT CẢ": "ALL",
        VALID: "VALID",
        "HỢP LỆ": "VALID",
        WARNING: "WARNING",
        "CẢNH BÁO": "WARNING",
        ERROR: "ERROR",
        LỖI: "ERROR",
      };
      const target = map[normalized] ?? "ALL";
      setFilterTab(target);
      return `Đã chuyển bộ lọc sang ${target}.`;
    },
  });

  usePageAction({
    id: "open-import-question",
    label: "Mở ngăn chỉnh sửa câu hỏi để xem chi tiết, rà soát và sửa lỗi trực tiếp",
    policy: "auto",
    paramsHint:
      "Số thứ tự câu hỏi (vd: '1', '3') hoặc 'first-error' (câu lỗi đầu tiên) hoặc 'first-warning' (câu cảnh báo đầu tiên)",
    enabled: annotatedDrafts.length > 0,
    run: (value) => {
      const raw = (value ?? "").trim().toLowerCase();
      if (!raw || raw === "first-error" || raw === "error" || raw === "lỗi") {
        const firstErr = annotatedDrafts.find((d) => d.validationErrors.length > 0);
        if (firstErr) {
          const idx = annotatedDrafts.indexOf(firstErr) + 1;
          setEditingTempId(firstErr.tempId);
          return `Đã mở Câu #${idx} (đang có lỗi) lên ngăn chỉnh sửa.`;
        }
        if (raw) return "Không còn câu hỏi nào đang có lỗi.";
      }
      if (raw === "first-warning" || raw === "warning" || raw === "cảnh báo") {
        const firstWarn = annotatedDrafts.find((d) => getDraftStatus(d) === "WARNING");
        if (firstWarn) {
          const idx = annotatedDrafts.indexOf(firstWarn) + 1;
          setEditingTempId(firstWarn.tempId);
          return `Đã mở Câu #${idx} (đang có cảnh báo) lên ngăn chỉnh sửa.`;
        }
        return "Không còn câu hỏi nào đang có cảnh báo.";
      }
      const numMatch = raw.match(/\d+/);
      const num = numMatch ? Number.parseInt(numMatch[0], 10) : 1;
      const target = annotatedDrafts[num - 1];
      if (!target) {
        return `Không tìm thấy Câu #${num} (hiện có ${annotatedDrafts.length} câu hỏi).`;
      }
      setEditingTempId(target.tempId);
      return `Đã mở Câu #${num} lên ngăn chỉnh sửa.`;
    },
  });

  usePageAction({
    id: "open-save-import-dialog",
    label: "Mở hộp thoại phân bổ và lưu các câu hỏi đã chọn vào ngân hàng",
    policy: "auto",
    enabled: stats.selectedValid > 0 && !isExtracting,
    run: () => {
      setSaveDialogOpen(true);
      return `Đã mở hộp thoại lưu ${stats.selectedValid} câu hỏi hợp lệ vào ngân hàng.`;
    },
  });

  // ---------------------------------------------------------------------------
  // Step 1: Upload & Deterministic Parse
  // ---------------------------------------------------------------------------

  const handleFileSelected = async (file: File, sheetOverrides: string[] = []) => {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      setSelectedFile(file);
      setRawFileBytes(bytes);

      const res = await parseDocMutation.mutateAsync({
        courseId,
        filename: file.name,
        fileBytes: bytes,
        selectedSheets: sheetOverrides,
      });

      setParsedDoc(res);
      setSelectedSheets(res.activeSheets.length > 0 ? [...res.activeSheets] : []);
      setScopeStartBlock(1);
      setScopeEndBlock(Math.min(res.blocks.length, DEFAULT_SCOPE_MAX_BLOCKS));
      setDrafts([]);
      setFailedChunks([]);
      setOverlapRemovedCount(0);
      setEditingTempId(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Không thể đọc tệp tải lên.";
      toast.error(msg);
    }
  };

  const handleToggleSheet = async (sheetName: string) => {
    if (!selectedFile || !rawFileBytes) return;
    const isSelected = selectedSheets.includes(sheetName);
    const nextSheets = isSelected
      ? selectedSheets.filter((s) => s !== sheetName)
      : [...selectedSheets, sheetName];
    if (nextSheets.length === 0) {
      toast.info("Cần chọn ít nhất 1 trang tính để đọc dữ liệu.");
      return;
    }
    setSelectedSheets(nextSheets);
    try {
      const res = await parseDocMutation.mutateAsync({
        courseId,
        filename: selectedFile.name,
        fileBytes: rawFileBytes,
        selectedSheets: nextSheets,
      });
      setParsedDoc(res);
      setScopeStartBlock(1);
      setScopeEndBlock(Math.min(res.blocks.length, DEFAULT_SCOPE_MAX_BLOCKS));
      setDrafts([]);
      setFailedChunks([]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Không thể chuyển trang tính.";
      toast.error(msg);
    }
  };

  // ---------------------------------------------------------------------------
  // Step 2: Streaming AI Extraction
  // ---------------------------------------------------------------------------

  const streamExtraction = async (
    blocksToProcess: ParsedBlockInput[],
    options?: { appendToExisting?: boolean; retryChunkIndex?: number },
  ) => {
    if (!parsedDoc || blocksToProcess.length === 0) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!options?.appendToExisting) {
      setIsExtracting(true);
      setDrafts([]);
      setFilterTab("ALL");
      setSearchQuery("");
      setFailedChunks([]);
      setCompletedChunks(0);
      setTotalChunks(0);
      setOverlapRemovedCount(0);
      setEditingTempId(null);
    }

    const collectedByChunk = new Map<number, QuestionDraftItem[]>();
    const collectedAnswerKeys: AnswerKeyEntry[] = [];
    const newFailed: FailedChunkRecord[] = [];
    const targetRetryIndex = options?.retryChunkIndex;

    const mergeIncomingItems = (incoming: QuestionDraftItem[], chunkIdxToReplace: number) => {
      setDrafts((prev) => {
        const base = options?.appendToExisting
          ? prev.filter((d) => d.chunkIndex !== chunkIdxToReplace)
          : Array.from(collectedByChunk.entries())
              .sort(([a], [b]) => a - b)
              .flatMap(([, items]) => items);
        const combined = options?.appendToExisting
          ? [...base, ...incoming].sort((a, b) => a.chunkIndex - b.chunkIndex)
          : base;
        const { merged, removedOverlapCount } = mergeAndDeduplicateChunkItems(combined);
        setOverlapRemovedCount(removedOverlapCount);
        return applyAnswerKeyEntries(merged, collectedAnswerKeys);
      });
    };

    const handleStreamEvent = (event: ExtractionStreamEvent) => {
      if (event.type === "plan" && !options?.appendToExisting) {
        setTotalChunks(event.totalChunks);
      } else if (event.type === "chunk_done") {
        const effectiveChunkIdx = targetRetryIndex ?? event.chunkIndex;
        if (event.answerKeyEntries?.length) {
          collectedAnswerKeys.push(...event.answerKeyEntries);
        }
        const items: QuestionDraftItem[] = event.questions.map((q, idx) => {
          const validationErrors = validateQuestionDraft(q);
          return {
            ...q,
            tempId: createTempId(effectiveChunkIdx, idx),
            chunkIndex: effectiveChunkIdx,
            selected: validationErrors.length === 0,
            validationErrors,
            duplicateWarning: null,
          };
        });
        collectedByChunk.set(effectiveChunkIdx, items);
        if (!options?.appendToExisting && !event.isRecovery) {
          setCompletedChunks((c) => c + 1);
        }
        mergeIncomingItems(items, effectiveChunkIdx);
      } else if (event.type === "chunk_error") {
        const failedRec: FailedChunkRecord = {
          chunkIndex: targetRetryIndex ?? event.chunkIndex,
          label: event.label,
          error: event.error,
          blocks: event.blocks,
        };
        if (options?.appendToExisting) {
          setFailedChunks((prev) => [
            ...prev.filter((f) => f.chunkIndex !== failedRec.chunkIndex),
            failedRec,
          ]);
        } else {
          newFailed.push(failedRec);
          setCompletedChunks((c) => c + 1);
          setFailedChunks([...newFailed]);
        }
      } else if (
        event.type === "complete" &&
        options?.appendToExisting &&
        event.succeededChunks > 0
      ) {
        toast.success("Đã đọc lại thành công phần bị lỗi.");
      }
    };

    try {
      const res = await fetch("/api/ai/extract-questions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          courseId,
          detectedFormat: parsedDoc.detectedFormat,
          headerRow: parsedDoc.headerRow,
          blocks: blocksToProcess,
          answerKeyText: parsedDoc.answerKeyText,
          defaultTopic: openedFromBank?.title || "Tổng quan",
        }),
      });

      if (!res.ok || !res.body) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Lỗi máy chủ AI (${res.status}).`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          handleStreamEvent(JSON.parse(trimmed) as ExtractionStreamEvent);
        }
      }

      // Flush any trailing NDJSON line without trailing newline
      const trailing = (buffer + decoder.decode()).trim();
      if (trailing) {
        handleStreamEvent(JSON.parse(trailing) as ExtractionStreamEvent);
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        toast.info("Đã dừng quá trình trích xuất AI. Các câu hỏi đã trích xuất vẫn được giữ lại.");
      } else {
        const msg = err instanceof Error ? err.message : "Trích xuất AI thất bại.";
        toast.error(msg);
        if (options?.appendToExisting && targetRetryIndex !== undefined) {
          setFailedChunks((prev) => [
            ...prev.filter((f) => f.chunkIndex !== targetRetryIndex),
            {
              chunkIndex: targetRetryIndex,
              label: `Phần #${targetRetryIndex + 1}`,
              error: msg,
              blocks: blocksToProcess,
            },
          ]);
        }
      }
    } finally {
      setIsExtracting(false);
      setRetryingChunkIdx(null);
      abortControllerRef.current = null;
    }
  };

  const handleStartExtraction = () => {
    if (!parsedDoc) return;
    const safeStart = Math.max(1, Math.min(scopeStartBlock, parsedDoc.blocks.length));
    const safeEnd = Math.max(safeStart, Math.min(scopeEndBlock, parsedDoc.blocks.length));
    const slicedBlocks: ParsedBlockInput[] = parsedDoc.blocks
      .slice(safeStart - 1, safeEnd)
      .map((b) => ({
        blockId: b.blockId,
        sourceRef: b.sourceRef,
        sectionHeading: b.sectionHeading,
        text: b.text,
        blockKind: b.blockKind,
        imageDataUri: b.imageDataUri || "",
      }));
    void streamExtraction(slicedBlocks);
  };

  const handleRetryFailedChunk = async (failed: FailedChunkRecord) => {
    setRetryingChunkIdx(failed.chunkIndex);
    setFailedChunks((prev) => prev.filter((f) => f.chunkIndex !== failed.chunkIndex));
    await streamExtraction(failed.blocks, {
      appendToExisting: true,
      retryChunkIndex: failed.chunkIndex,
    });
  };

  // ---------------------------------------------------------------------------
  // Step 3: Drawer Edits & Contextual Bulk Actions
  // ---------------------------------------------------------------------------

  const applyDrawerUpdate = (tempId: string, value: QuestionEditorValue) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.tempId !== tempId) return d;
        const next: QuestionDraftItem = {
          ...d,
          text: value.text.trim(),
          questionType: value.questionType,
          difficulty: value.difficulty,
          topic: value.topic.trim() || "Tổng quan",
          explanation: value.explanation.trim(),
          options: value.options
            .filter((o) => o.optionText.trim().length > 0)
            .map((o) => ({
              optionText: o.optionText.trim(),
              isCorrect: value.questionType === "FILL_IN_BLANK" ? true : o.isCorrect,
            })),
          warnings: [],
          confidence: "HIGH",
        };
        const validationErrors = validateQuestionDraft(next);
        return {
          ...next,
          validationErrors,
          selected: validationErrors.length === 0 ? true : d.selected,
        };
      }),
    );
  };

  const handleSaveFromDrawer = (value: QuestionEditorValue) => {
    if (!editingTempId) return;
    applyDrawerUpdate(editingTempId, value);
    setEditingTempId(null);
    toast.success("Đã cập nhật câu hỏi.");
  };

  const handleSaveAndNextError = (value: QuestionEditorValue) => {
    if (!editingTempId) return;
    applyDrawerUpdate(editingTempId, value);
    const nextErr = remainingOtherErrors[0];
    if (nextErr) {
      setEditingTempId(nextErr.tempId);
      toast.success("Đã lưu và chuyển sang câu lỗi tiếp theo.");
    } else {
      setEditingTempId(null);
      toast.success("Đã sửa xong toàn bộ câu lỗi!");
    }
  };

  const handleOpenFirstError = () => {
    const firstErr = annotatedDrafts.find((d) => d.validationErrors.length > 0);
    if (firstErr) {
      setEditingTempId(firstErr.tempId);
    }
  };

  const handleToggleSelectAllFiltered = (checked: boolean) => {
    const filteredIds = new Set(
      filteredDrafts
        .filter(({ draft }) => draft.validationErrors.length === 0)
        .map(({ draft }) => draft.tempId),
    );
    setDrafts((prev) =>
      prev.map((d) => (filteredIds.has(d.tempId) ? { ...d, selected: checked } : d)),
    );
  };

  const handleBulkDifficultyChange = (diff: QuestionDifficultyValue) => {
    setDrafts((prev) => prev.map((d) => (isSavable(d) ? { ...d, difficulty: diff } : d)));
    toast.success(
      `Đã đổi độ khó sang ${getDifficultyLabel(diff)} cho ${stats.selectedValid} câu đang chọn.`,
    );
  };

  const handleBulkApplyTopic = () => {
    const trimmed = bulkTopicInput.trim();
    if (!trimmed) return;
    setDrafts((prev) => prev.map((d) => (isSavable(d) ? { ...d, topic: trimmed } : d)));
    setBulkTopicInput("");
    setShowBulkTopicBar(false);
    toast.success(`Đã gắn chủ đề "${trimmed}" cho ${stats.selectedValid} câu đang chọn.`);
  };

  const handleBulkDeleteSelected = () => {
    setDrafts((prev) => prev.filter((d) => !isSavable(d)));
    toast.info(`Đã xóa ${stats.selectedValid} câu hỏi khỏi danh sách tạm.`);
  };

  // ---------------------------------------------------------------------------
  // Step 4: Save to Bank & Export Standard Files
  // ---------------------------------------------------------------------------

  const selectedPayload = useMemo(
    () =>
      annotatedDrafts.filter(isSavable).map((d) => ({
        questionType: d.questionType,
        difficulty: d.difficulty,
        text: d.text.trim(),
        explanation: d.explanation.trim(),
        topic: d.topic.trim() || "Tổng quan",
        options: d.options
          .filter((o) => o.optionText.trim().length > 0)
          .map((o) => ({ optionText: o.optionText.trim(), isCorrect: o.isCorrect })),
      })),
    [annotatedDrafts],
  );

  const handleExportJson = () => {
    const payload = selectedPayload;
    if (payload.length === 0) {
      toast.error("Không có câu hỏi hợp lệ nào được chọn để xuất JSON.");
      return;
    }
    const exportObj = {
      schemaVersion: "1.0",
      exportedAt: new Date().toISOString(),
      sourceFilename: selectedFile?.name ?? "",
      questionCount: payload.length,
      questions: payload,
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const baseName = (selectedFile?.name ?? "question_bank").replace(/\.[^.]+$/, "");
    downloadBlob(blob, `${baseName}_standard.json`);
    toast.success(`Đã xuất ${payload.length} câu hỏi ra tệp JSON chuẩn.`);
  };

  const handleExportExcel = async () => {
    const payload = selectedPayload;
    if (payload.length === 0) {
      toast.error("Không có câu hỏi hợp lệ nào được chọn để xuất Excel.");
      return;
    }
    try {
      const res = await exportExcelMutation.mutateAsync({
        courseId,
        title: selectedFile?.name?.replace(/\.[^.]+$/, "") || "question_bank",
        questions: payload,
      });
      const bytes = new Uint8Array(res.fileBytes);
      const blob = new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      downloadBlob(blob, res.filename || "questions_standard.xlsx");
      toast.success(`Đã xuất ${payload.length} câu hỏi ra tệp Excel chuẩn (.xlsx).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Xuất tệp Excel thất bại.";
      toast.error(msg);
    }
  };

  const progressPercent =
    totalChunks > 0 ? Math.min(100, Math.round((completedChunks / totalChunks) * 100)) : 0;

  const stage = isExtracting ? "EXTRACT" : annotatedDrafts.length > 0 ? "REVIEW" : "UPLOAD";
  const currentStep = stage === "UPLOAD" ? 1 : stage === "EXTRACT" ? 2 : 3;
  const allFilteredSelected =
    filteredDrafts.length > 0 &&
    filteredDrafts.every(({ draft }) => draft.selected || draft.validationErrors.length > 0);
  const totalBlocks = parsedDoc?.blocks.length ?? 0;
  const isPartialScope = scopeStartBlock > 1 || scopeEndBlock < totalBlocks;

  const handleRequestNewFile = () => {
    if (drafts.length > 0) setConfirmAction("REPLACE_FILE");
    else fileInputRef.current?.click();
  };

  const handleConfirmAction = () => {
    if (confirmAction === "REPLACE_FILE") fileInputRef.current?.click();
    if (confirmAction === "DELETE_SELECTED") handleBulkDeleteSelected();
    setConfirmAction(null);
  };

  return (
    <div className="bg-background text-foreground pb-12">
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <header className="space-y-4">
          <Link
            href={`/studio/courses/${courseId}/question-bank`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Bộ câu hỏi
          </Link>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <h1 className="text-2xl font-bold tracking-tight">Nhập câu hỏi bằng AI</h1>
            <ol className="flex items-center gap-4 text-sm">
              {["Chọn tệp", "AI đọc đề", "Kiểm tra và lưu"].map((label, index) => {
                const step = index + 1;
                const isDone = currentStep > step;
                const isActive = currentStep === step;
                return (
                  <li
                    key={label}
                    aria-current={isActive ? "step" : undefined}
                    className="flex items-center gap-2"
                  >
                    <span
                      className={cn(
                        "size-6 shrink-0 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums",
                        isDone || isActive
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {isDone ? <Check aria-hidden="true" className="size-3.5" /> : step}
                    </span>
                    <span
                      className={cn(
                        isActive
                          ? "font-semibold text-foreground"
                          : "sr-only text-muted-foreground sm:not-sr-only",
                      )}
                    >
                      {label}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </header>

        <input
          ref={fileInputRef}
          type="file"
          accept=".docx,.xlsx,.csv,.pdf,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFileSelected(file);
            e.target.value = "";
          }}
        />

        {/* Step 1a: Pick a file */}
        {stage === "UPLOAD" && !parsedDoc && (
          <ButtonPrimitive
            type="button"
            disabled={parseDocMutation.isPending}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFileSelected(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "w-full min-h-72 flex flex-col items-center justify-center gap-4 border-2 border-dashed rounded-2xl px-6 py-12 text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isDraggingOver
                ? "border-primary bg-primary/5"
                : "border-border bg-card hover:border-primary/50",
            )}
          >
            {parseDocMutation.isPending ? (
              <>
                <Progress.Circular size="md" />
                <span className="text-base font-semibold">Đang mở {selectedFile?.name}…</span>
              </>
            ) : (
              <>
                <FileUp aria-hidden="true" className="size-9 text-primary" />
                <span className="space-y-1.5">
                  <span className="block text-base font-semibold">
                    Kéo thả tệp vào đây hoặc nhấn để chọn tệp
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    Word, Excel, CSV, PDF hoặc ảnh chụp đề, tối đa 10 MB
                  </span>
                </span>
                <span className="max-w-md text-sm text-muted-foreground">
                  Đề không cần theo mẫu. AI tự tách câu hỏi và nhận ra đáp án được in đậm, gạch
                  chân, tô màu hoặc ghi ở cuối đề.
                </span>
              </>
            )}
          </ButtonPrimitive>
        )}

        {/* Current file: stays visible through every step */}
        {parsedDoc && (
          <section
            aria-label="Tệp đang nhập"
            className="rounded-2xl bg-card border border-border divide-y divide-border/70"
          >
            <div className="flex items-center gap-3 p-4 sm:px-5">
              {parsedDoc.detectedFormat === "xlsx" || parsedDoc.detectedFormat === "csv" ? (
                <FileSpreadsheet aria-hidden="true" className="size-6 text-primary shrink-0" />
              ) : (
                <FileText aria-hidden="true" className="size-6 text-primary shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" title={selectedFile?.name}>
                  {selectedFile?.name}
                </p>
                <p className="text-sm text-muted-foreground tabular-nums">
                  {stage === "UPLOAD"
                    ? `Có khoảng ${parsedDoc.estimatedItemCount} câu hỏi`
                    : isPartialScope
                      ? `Đã chọn phần ${scopeStartBlock} đến ${scopeEndBlock} trong ${totalBlocks} phần`
                      : "Đọc toàn bộ tệp"}
                </p>
              </div>
              {stage !== "EXTRACT" && (
                <Button
                  type="button"
                  variant="outlined"
                  size="sm"
                  disabled={parseDocMutation.isPending}
                  onClick={handleRequestNewFile}
                  className="shrink-0"
                >
                  Đổi tệp
                </Button>
              )}
            </div>

            {/* Step 1b: Confirm what to read */}
            {stage === "UPLOAD" && (
              <div className="p-4 sm:p-5 space-y-5">
                {parsedDoc.warnings.length > 0 && (
                  <ul className="space-y-1.5">
                    {parsedDoc.warnings.map((warning) => (
                      <li
                        key={warning}
                        className="flex items-start gap-2 text-sm font-medium text-warning-text"
                      >
                        <AlertTriangle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
                        <span>{warning}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {parsedDoc.sheetNames.length > 1 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">Lấy câu hỏi từ các trang tính</p>
                    <div className="flex flex-wrap gap-2">
                      {parsedDoc.sheetNames.map((sheet) => (
                        <Chip
                          key={sheet}
                          variant="filter"
                          selected={selectedSheets.includes(sheet)}
                          aria-pressed={selectedSheets.includes(sheet)}
                          disabled={parseDocMutation.isPending}
                          onClick={() => void handleToggleSheet(sheet)}
                        >
                          {sheet}
                        </Chip>
                      ))}
                    </div>
                  </div>
                )}

                <Collapsible key={selectedFile?.name} defaultOpen={isPartialScope}>
                  <Collapsible.Trigger className="group w-auto justify-start gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                    Chỉ đọc một phần của tệp
                    <ChevronDown
                      aria-hidden="true"
                      className="size-4 transition-transform group-data-[panel-open]:rotate-180"
                    />
                  </Collapsible.Trigger>
                  <Collapsible.Content>
                    <div className="pt-3 space-y-2">
                      <div className="flex items-center gap-2 text-sm">
                        <span>Từ</span>
                        <Input
                          type="number"
                          min={1}
                          max={totalBlocks}
                          value={scopeStartBlock}
                          onChange={(e) => setScopeStartBlock(Number(e.target.value) || 1)}
                          aria-label="Đọc từ phần"
                          className="w-24"
                        />
                        <span>đến</span>
                        <Input
                          type="number"
                          min={scopeStartBlock}
                          max={totalBlocks}
                          value={scopeEndBlock}
                          onChange={(e) => setScopeEndBlock(Number(e.target.value) || totalBlocks)}
                          aria-label="Đọc đến phần"
                          className="w-24"
                        />
                      </div>
                      <p className="text-sm text-muted-foreground tabular-nums">
                        Tệp có {totalBlocks} phần. Mỗi phần là một đoạn văn, một dòng bảng hoặc một
                        trang ảnh.
                      </p>
                    </div>
                  </Collapsible.Content>
                </Collapsible>

                <Button
                  type="button"
                  variant="filled"
                  size="lg"
                  disabled={parseDocMutation.isPending || totalBlocks === 0}
                  onClick={handleStartExtraction}
                  className="w-full sm:w-auto"
                >
                  <Sparkles aria-hidden="true" />
                  Trích xuất câu hỏi
                </Button>
              </div>
            )}

            {/* Step 2: Extraction progress */}
            {stage === "EXTRACT" && (
              <div className="p-4 sm:p-5 flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex-1 space-y-2.5">
                  <p aria-live="polite" className="text-sm font-semibold tabular-nums">
                    {drafts.length > 0
                      ? `AI đang đọc đề, đã tìm thấy ${drafts.length} câu hỏi`
                      : "AI đang đọc đề…"}
                  </p>
                  <Progress
                    value={completedChunks > 0 ? progressPercent : null}
                    label="Tiến độ đọc đề"
                    thickness="thick"
                  />
                </div>
                <Button
                  type="button"
                  variant="outlined"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="shrink-0"
                >
                  <Square aria-hidden="true" />
                  Dừng
                </Button>
              </div>
            )}

            {failedChunks.length > 0 && (
              <div className="p-4 sm:p-5 space-y-3">
                <p className="flex items-start gap-2 text-sm font-semibold text-destructive">
                  <XCircle aria-hidden="true" className="size-4 shrink-0 mt-0.5" />
                  {failedChunks.length} phần chưa đọc được. Câu hỏi ở các phần khác vẫn được giữ.
                </p>
                <ul className="space-y-2">
                  {failedChunks.map((chunk) => (
                    <li
                      key={chunk.chunkIndex}
                      className="flex flex-col items-start gap-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="min-w-0 wrap-anywhere">
                        <span className="font-medium">{chunk.label}</span>
                        <span className="block text-muted-foreground">{chunk.error}</span>
                      </span>
                      <Button
                        type="button"
                        variant="outlined"
                        size="sm"
                        disabled={isExtracting || retryingChunkIdx !== null}
                        onClick={() => void handleRetryFailedChunk(chunk)}
                        className="shrink-0"
                      >
                        <RotateCcw aria-hidden="true" />
                        Thử lại
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {/* Step 3: Review */}
        {annotatedDrafts.length > 0 && (
          <section
            aria-label="Câu hỏi AI tìm được"
            className="rounded-2xl bg-card border border-border"
          >
            {stage === "REVIEW" && (
              <div className="p-4 sm:p-5 space-y-4 border-b border-border/70">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <h2 className="text-lg font-bold tabular-nums">
                      Tìm thấy {stats.total} câu hỏi
                    </h2>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {stats.error > 0
                        ? `${stats.error} câu cần sửa thì mới lưu được.`
                        : stats.warning > 0
                          ? `Lưu được tất cả, nhưng có ${stats.warning} câu nên xem lại.`
                          : "Tất cả đều sẵn sàng để lưu."}
                      {overlapRemovedCount > 0 && ` Đã gộp ${overlapRemovedCount} câu bị lặp.`}
                    </p>
                  </div>
                  {stats.error > 0 && (
                    <Button
                      type="button"
                      variant="tonal"
                      onClick={handleOpenFirstError}
                      className="shrink-0"
                    >
                      <Pencil aria-hidden="true" />
                      Sửa {stats.error} câu lỗi
                    </Button>
                  )}
                </div>

                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { key: "ALL", label: "Tất cả", count: stats.total },
                        { key: "ERROR", label: "Cần sửa", count: stats.error },
                        { key: "WARNING", label: "Nên xem lại", count: stats.warning },
                        { key: "VALID", label: "Sẵn sàng", count: stats.valid },
                      ] as Array<{ key: FilterTab; label: string; count: number }>
                    )
                      .filter((tab) => tab.count > 0 || tab.key === filterTab)
                      .map((tab) => (
                        <Chip
                          key={tab.key}
                          variant="filter"
                          selected={filterTab === tab.key}
                          aria-pressed={filterTab === tab.key}
                          onClick={() => setFilterTab(tab.key)}
                        >
                          {tab.label} ({tab.count})
                        </Chip>
                      ))}
                  </div>
                  <div className="lg:w-64">
                    <Input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm câu hỏi…"
                      aria-label="Tìm câu hỏi"
                      startAdornment={
                        <Search aria-hidden="true" className="size-4 text-muted-foreground" />
                      }
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-3 text-sm font-medium cursor-pointer">
                    <Checkbox
                      checked={allFilteredSelected}
                      onCheckedChange={(checked) => handleToggleSelectAllFiltered(Boolean(checked))}
                    />
                    <span className="tabular-nums">Đang chọn {stats.selectedValid} câu</span>
                  </label>
                  <Menu>
                    <Menu.Trigger
                      render={
                        <Button
                          type="button"
                          variant="outlined"
                          size="sm"
                          disabled={stats.selectedValid === 0}
                        >
                          Sửa các câu đã chọn
                          <ChevronDown aria-hidden="true" />
                        </Button>
                      }
                    />
                    <Menu.Content sideOffset={6}>
                      {(["EASY", "MEDIUM", "HARD"] as const).map((difficulty) => (
                        <Menu.Item
                          key={difficulty}
                          onClick={() => handleBulkDifficultyChange(difficulty)}
                        >
                          Đặt độ khó: {getDifficultyLabel(difficulty)}
                        </Menu.Item>
                      ))}
                      <Menu.Separator />
                      <Menu.Item onClick={() => setShowBulkTopicBar(true)}>Đặt chủ đề…</Menu.Item>
                      <Menu.Separator />
                      <Menu.Item destructive onClick={() => setConfirmAction("DELETE_SELECTED")}>
                        Xóa {stats.selectedValid} câu
                      </Menu.Item>
                    </Menu.Content>
                  </Menu>
                </div>

                {showBulkTopicBar && stats.selectedValid > 0 && (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleBulkApplyTopic();
                    }}
                  >
                    <div className="min-w-48 flex-1">
                      <Input
                        value={bulkTopicInput}
                        onChange={(e) => setBulkTopicInput(e.target.value)}
                        placeholder="Ví dụ: Chương 1"
                        aria-label={`Chủ đề cho ${stats.selectedValid} câu đang chọn`}
                      />
                    </div>
                    <Button type="submit" variant="tonal" disabled={!bulkTopicInput.trim()}>
                      Đặt chủ đề
                    </Button>
                    <Button type="button" variant="text" onClick={() => setShowBulkTopicBar(false)}>
                      Hủy
                    </Button>
                  </form>
                )}
              </div>
            )}

            {stage === "REVIEW" && filteredDrafts.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-muted-foreground">
                Không có câu hỏi nào khớp. Thử từ khóa khác hoặc chọn “Tất cả”.
              </p>
            ) : (
              <ImportReviewList
                items={filteredDrafts}
                readOnly={stage === "EXTRACT"}
                onToggle={(tempId, selected) =>
                  setDrafts((prev) =>
                    prev.map((d) => (d.tempId === tempId ? { ...d, selected } : d)),
                  )
                }
                onEdit={setEditingTempId}
                onDelete={(tempId) => setDrafts((prev) => prev.filter((d) => d.tempId !== tempId))}
              />
            )}
          </section>
        )}

        {/* Save bar: end padding keeps it clear of the floating AI assistant button */}
        {stage === "REVIEW" && (
          <div className="sticky bottom-4 z-20 rounded-2xl bg-card border border-border shadow-md py-3 ps-4 pe-20 sm:ps-5 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="filled"
              size="lg"
              onClick={() => setSaveDialogOpen(true)}
              disabled={stats.selectedValid === 0 || bulkAddMutation.isPending}
            >
              <Save aria-hidden="true" />
              Lưu {stats.selectedValid} câu hỏi
            </Button>
            <Menu>
              <Menu.Trigger
                render={
                  <Button
                    type="button"
                    variant="text"
                    size="lg"
                    disabled={stats.selectedValid === 0 || exportExcelMutation.isPending}
                  >
                    <Download aria-hidden="true" />
                    <span className="sr-only sm:not-sr-only">Tải về</span>
                  </Button>
                }
              />
              <Menu.Content sideOffset={6} align="start">
                <Menu.Item onClick={() => void handleExportExcel()}>Tệp Excel (.xlsx)</Menu.Item>
                <Menu.Item onClick={handleExportJson}>Tệp JSON (.json)</Menu.Item>
              </Menu.Content>
            </Menu>
            {stats.error > 0 && (
              <p className="hidden text-sm text-muted-foreground tabular-nums sm:block">
                Chưa gồm {stats.error} câu cần sửa
              </p>
            )}
          </div>
        )}
      </main>

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
      >
        <AlertDialog.Content>
          <AlertDialog.Header>
            <AlertDialog.Title>
              {confirmAction === "DELETE_SELECTED"
                ? `Xóa ${stats.selectedValid} câu đang chọn?`
                : "Đổi sang tệp khác?"}
            </AlertDialog.Title>
            <AlertDialog.Description>
              {confirmAction === "DELETE_SELECTED"
                ? "Các câu này sẽ bị bỏ khỏi danh sách. Muốn lấy lại, bạn phải trích xuất lại tệp."
                : `${stats.total} câu hỏi vừa trích xuất chưa được lưu và sẽ mất khi bạn mở tệp mới.`}
            </AlertDialog.Description>
          </AlertDialog.Header>
          <AlertDialog.Footer>
            <AlertDialog.Close render={<Button variant="outlined">Giữ lại</Button>} />
            <Button variant="destructive" onClick={handleConfirmAction}>
              {confirmAction === "DELETE_SELECTED" ? "Xóa" : "Chọn tệp khác"}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Content>
      </AlertDialog>

      {/* Smart Multi-Bank Distribution & Save Dialog */}
      <SmartSaveBanksDialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        banks={banks}
        defaultBankId={openedFromBank?.id ?? ""}
        selectedQuestions={selectedPayload}
        onCreateBank={async ({ title, category, description }) => {
          const created = await createBankMutation.mutateAsync({
            courseId,
            title,
            category,
            description,
          });
          await refetchBanks();
          return created;
        }}
        onBulkSaveToBank={async (bankId, questions) => {
          const res = await bulkAddMutation.mutateAsync({ bankId, questions });
          return res.createdCount;
        }}
        onAllComplete={(totalSaved, bankCount) => {
          setSaveDialogOpen(false);
          toast.success(`Đã lưu thành công ${totalSaved} câu hỏi vào ${bankCount} bộ câu hỏi!`);
          onSaved();
          router.push(`/studio/courses/${courseId}/question-bank`);
        }}
      />

      {/* Shared Unified Master-Detail Drawer */}
      <QuestionEditorDrawer
        key={activeDrawerItem?.tempId ?? "closed"}
        open={activeDrawerItem !== null}
        onOpenChange={(open) => {
          if (!open) setEditingTempId(null);
        }}
        title={activeDrawerItem ? `Chỉnh sửa Câu #${activeDrawerIdx + 1}` : "Chỉnh sửa câu hỏi"}
        subtitle={
          activeDrawerItem?.sourceRef ? `Nguồn trong tệp: ${activeDrawerItem.sourceRef}` : undefined
        }
        initialValue={
          activeDrawerItem
            ? {
                text: activeDrawerItem.text,
                questionType: activeDrawerItem.questionType,
                difficulty: activeDrawerItem.difficulty,
                topic: activeDrawerItem.topic || "Tổng quan",
                explanation: activeDrawerItem.explanation,
                options: activeDrawerItem.options,
              }
            : EMPTY_QUESTION_VALUE
        }
        warnings={
          activeDrawerItem
            ? [
                ...(activeDrawerItem.duplicateWarning ? [activeDrawerItem.duplicateWarning] : []),
                ...activeDrawerItem.warnings,
              ]
            : []
        }
        submitLabel="Áp dụng thay đổi"
        allowAutoApply
        onSubmit={handleSaveFromDrawer}
        navigation={
          activeDrawerItem
            ? {
                currentIndex: activeDrawerIdx,
                totalCount: annotatedDrafts.length,
                onPrev:
                  activeDrawerIdx > 0
                    ? () => setEditingTempId(annotatedDrafts[activeDrawerIdx - 1].tempId)
                    : undefined,
                onNext:
                  activeDrawerIdx < annotatedDrafts.length - 1
                    ? () => setEditingTempId(annotatedDrafts[activeDrawerIdx + 1].tempId)
                    : undefined,
                nextErrorCount: remainingOtherErrors.length,
                onSaveAndNextError: handleSaveAndNextError,
              }
            : undefined
        }
      />
    </div>
  );
}

export default function QuestionBankImportPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const [sessionKey, setSessionKey] = useState(0);
  const savedRef = useRef(false);

  // Cache Components hides this page on navigation instead of unmounting it. Start a fresh import
  // once a saved one is left; unsaved drafts are kept so instructors can come back to them.
  useLayoutEffect(() => {
    return () => {
      if (savedRef.current) {
        savedRef.current = false;
        setSessionKey((key) => key + 1);
      }
    };
  }, []);

  return (
    <Suspense
      fallback={
        <div className="py-24 flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <QuestionImportWorkspace
        key={sessionKey}
        params={params}
        onSaved={() => {
          savedRef.current = true;
        }}
      />
    </Suspense>
  );
}
