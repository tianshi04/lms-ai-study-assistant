"use client";

import React, { Suspense, use, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Layers,
  LayoutGrid,
  List,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Wrench,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/Checkbox";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Progress } from "@/components/ui/Progress";
import { Select } from "@/components/ui/Select";
import { Table } from "@/components/ui/Table";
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

const DEFAULT_SCOPE_MAX_BLOCKS = 300;

type FilterTab = "ALL" | "VALID" | "WARNING" | "ERROR";
type ViewMode = "TABLE" | "CARDS";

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

function getQuestionTypeLabel(type: string): string {
  switch (type) {
    case "MULTIPLE_CHOICE":
      return "Nhiều đáp án";
    case "TRUE_FALSE":
      return "Đúng / Sai";
    case "FILL_IN_BLANK":
      return "Điền khuyết";
    default:
      return "1 đáp án";
  }
}

function getDifficultyLabel(diff: string): string {
  switch (diff) {
    case "EASY":
      return "Dễ";
    case "HARD":
      return "Khó";
    default:
      return "Trung bình";
  }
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
  const [uploadPanelExpanded, setUploadPanelExpanded] = useState<boolean>(true);
  const [saveDialogOpen, setSaveDialogOpen] = useState<boolean>(false);

  // Target Bank State
  const [targetBankId, setTargetBankId] = useState<string>(initialBankIdFromQuery);
  const [newBankTitle, setNewBankTitle] = useState<string>("");
  const [showInlineCreateBank, setShowInlineCreateBank] = useState<boolean>(false);

  // AI Extraction Progress State
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [totalChunks, setTotalChunks] = useState<number>(0);
  const [completedChunks, setCompletedChunks] = useState<number>(0);
  const [activeChunkLabel, setActiveChunkLabel] = useState<string>("");
  const [failedChunks, setFailedChunks] = useState<FailedChunkRecord[]>([]);
  const [retryingChunkIdx, setRetryingChunkIdx] = useState<number | null>(null);
  const [overlapRemovedCount, setOverlapRemovedCount] = useState<number>(0);

  // Review Table + Drawer + Bulk Actions State
  const [drafts, setDrafts] = useState<QuestionDraftItem[]>([]);
  const [filterTab, setFilterTab] = useState<FilterTab>("ALL");
  const [viewMode, setViewMode] = useState<ViewMode>("TABLE");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [editingTempId, setEditingTempId] = useState<string | null>(null);
  const [bulkTopicInput, setBulkTopicInput] = useState<string>("");
  const [showBulkTopicBar, setShowBulkTopicBar] = useState<boolean>(false);

  const effectiveBankId = targetBankId || banks[0]?.id || "";
  const selectedBank = useMemo(
    () => banks.find((b) => b.id === effectiveBankId) ?? null,
    [banks, effectiveBankId],
  );

  const existingBankTexts = useMemo(
    () => (selectedBank?.questions ?? []).map((q) => q.text),
    [selectedBank],
  );

  const annotatedDrafts = useMemo(
    () => annotateContentDuplicates(drafts, existingBankTexts),
    [drafts, existingBankTexts],
  );

  const stats = useMemo(() => {
    let valid = 0;
    let warning = 0;
    let error = 0;
    let selectedTotal = 0;
    let selectedValid = 0;
    let selectedInvalid = 0;

    for (const d of annotatedDrafts) {
      const hasErr = d.validationErrors.length > 0;
      const hasWarn =
        !hasErr && (d.warnings.length > 0 || d.confidence === "LOW" || Boolean(d.duplicateWarning));
      if (hasErr) error += 1;
      else if (hasWarn) warning += 1;
      else valid += 1;

      if (d.selected) {
        selectedTotal += 1;
        if (hasErr) selectedInvalid += 1;
        else selectedValid += 1;
      }
    }
    return {
      total: annotatedDrafts.length,
      valid,
      warning,
      error,
      selectedTotal,
      selectedValid,
      selectedInvalid,
    };
  }, [annotatedDrafts]);

  const filteredDrafts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return annotatedDrafts.filter((d) => {
      const hasErr = d.validationErrors.length > 0;
      const hasWarn =
        !hasErr && (d.warnings.length > 0 || d.confidence === "LOW" || Boolean(d.duplicateWarning));

      if (filterTab === "ERROR" && !hasErr) return false;
      if (filterTab === "WARNING" && !hasWarn) return false;
      if (filterTab === "VALID" && hasErr) return false;

      if (q) {
        const hay =
          `${d.text} ${d.topic} ${d.explanation} ${d.options.map((o) => o.optionText).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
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
        const firstWarn = annotatedDrafts.find(
          (d) =>
            d.validationErrors.length === 0 &&
            (d.warnings.length > 0 || d.confidence === "LOW" || Boolean(d.duplicateWarning)),
        );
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
      setUploadPanelExpanded(true);
      setDrafts([]);
      setFailedChunks([]);
      setOverlapRemovedCount(0);
      setEditingTempId(null);
      toast.success(
        `Đã đọc tệp ${file.name} (${res.blocks.length} đoạn/dòng, ước tính ~${res.estimatedItemCount} câu hỏi).`,
      );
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
      } else if (event.type === "chunk_start") {
        setActiveChunkLabel(event.label);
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
      } else if (event.type === "complete") {
        setActiveChunkLabel("");
        if (!options?.appendToExisting) {
          setUploadPanelExpanded(false);
          toast.success(
            `Hoàn tất trích xuất (${event.succeededChunks}/${event.totalChunks} phần thành công).`,
          );
        } else if (event.succeededChunks > 0) {
          toast.success("Đã trích xuất lại thành công phần bị lỗi.");
        }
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
          defaultTopic: selectedBank?.title || "Tổng quan",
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
    const filteredIds = new Set(filteredDrafts.map((d) => d.tempId));
    setDrafts((prev) =>
      prev.map((d) => (filteredIds.has(d.tempId) ? { ...d, selected: checked } : d)),
    );
  };

  const handleBulkDifficultyChange = (diff: QuestionDifficultyValue) => {
    setDrafts((prev) => prev.map((d) => (d.selected ? { ...d, difficulty: diff } : d)));
    toast.success(
      `Đã đổi độ khó sang ${getDifficultyLabel(diff)} cho ${stats.selectedTotal} câu đang chọn.`,
    );
  };

  const handleBulkApplyTopic = () => {
    const trimmed = bulkTopicInput.trim();
    if (!trimmed) return;
    setDrafts((prev) => prev.map((d) => (d.selected ? { ...d, topic: trimmed } : d)));
    setBulkTopicInput("");
    setShowBulkTopicBar(false);
    toast.success(`Đã gắn chủ đề "${trimmed}" cho ${stats.selectedTotal} câu đang chọn.`);
  };

  const handleBulkDeleteSelected = () => {
    setDrafts((prev) => prev.filter((d) => !d.selected));
    toast.info(`Đã xóa ${stats.selectedTotal} câu hỏi khỏi danh sách tạm.`);
  };

  // ---------------------------------------------------------------------------
  // Step 4: Save to Bank & Export Standard Files
  // ---------------------------------------------------------------------------

  const handleInlineCreateBank = async () => {
    if (!newBankTitle.trim()) return;
    try {
      const created = await createBankMutation.mutateAsync({
        courseId,
        title: newBankTitle.trim(),
        category: "PRACTICE",
        description: "Tạo từ công cụ AI Import câu hỏi",
      });
      await refetchBanks();
      setTargetBankId(created.id);
      setNewBankTitle("");
      setShowInlineCreateBank(false);
      toast.success(`Đã tạo bộ câu hỏi "${created.title}".`);
    } catch {
      toast.error("Không thể tạo bộ câu hỏi mới.");
    }
  };

  const selectedPayload = useMemo(
    () =>
      annotatedDrafts
        .filter((d) => d.selected && d.validationErrors.length === 0)
        .map((d) => ({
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
        title:
          selectedBank?.title || selectedFile?.name?.replace(/\.[^.]+$/, "") || "question_bank",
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

  const currentStep = annotatedDrafts.length > 0 ? (stats.error === 0 ? 3 : 2) : 1;
  const allFilteredSelected = filteredDrafts.length > 0 && filteredDrafts.every((d) => d.selected);

  return (
    <div className="min-h-screen bg-background text-foreground pb-12">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Compact Header + 3-Step Stepper */}
        <section className="rounded-2xl bg-card border border-border/80 p-5 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <Link
              href={`/studio/courses/${courseId}/question-bank`}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              <span>Quay lại bộ câu hỏi</span>
            </Link>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl font-bold text-foreground tracking-tight">
                Nhập câu hỏi bằng AI
              </h1>
              <Badge variant="secondary" size="sm">
                Word · Excel · CSV · PDF · Ảnh
              </Badge>
            </div>
          </div>

          {/* 3-Step Progress Stepper */}
          <ol className="flex items-center gap-2 sm:gap-3 text-xs font-medium flex-wrap">
            {[
              { step: 1, label: "Tải tệp & phạm vi" },
              { step: 2, label: "Duyệt & sửa lỗi" },
              { step: 3, label: "Lưu / xuất chuẩn" },
            ].map((item, idx) => {
              const isDone = currentStep > item.step;
              const isActive = currentStep === item.step;
              return (
                <li key={item.step} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "size-6 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums",
                      isDone
                        ? "bg-success text-success-foreground"
                        : isActive
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {isDone ? <Check aria-hidden="true" className="size-3.5" /> : item.step}
                  </span>
                  <span
                    className={
                      isActive || isDone ? "text-foreground font-semibold" : "text-muted-foreground"
                    }
                  >
                    {item.label}
                  </span>
                  {idx < 2 && (
                    <span className="text-border hidden sm:inline" aria-hidden="true">
                      /
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Hidden File Input */}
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

        {/* Step 1: Collapsible Upload & Scope Card */}
        <section className="rounded-2xl bg-card border border-border/80 p-5 space-y-4">
          {parsedDoc && !uploadPanelExpanded && !isExtracting ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap text-xs">
                <Badge variant="secondary" size="sm">
                  {parsedDoc.detectedFormat.toUpperCase()}
                </Badge>
                <span className="font-semibold text-foreground">{selectedFile?.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  · Phạm vi #{scopeStartBlock}–#{scopeEndBlock}/{parsedDoc.blocks.length}
                </span>
                {selectedBank && (
                  <span className="text-muted-foreground">
                    · Đích:{" "}
                    <strong className="text-foreground font-medium">{selectedBank.title}</strong>
                  </span>
                )}
                {overlapRemovedCount > 0 && (
                  <Badge variant="muted" size="sm">
                    Đã gộp {overlapRemovedCount} câu trùng mép nối
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outlined"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-1.5"
                >
                  <FileUp aria-hidden="true" className="size-3.5" />
                  Đổi tệp
                </Button>
                <Button
                  type="button"
                  variant="text"
                  size="sm"
                  onClick={() => setUploadPanelExpanded(true)}
                  className="gap-1"
                >
                  <span>Mở rộng</span>
                  <ChevronDown aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Bước 1: Chọn tài liệu, bộ câu hỏi đích &amp; phạm vi
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Đọc cấu trúc &amp; giữ dấu đáp án (in đậm, gạch chân, màu chữ, tô sáng) ngay
                    trên máy chủ với 0 đồng token AI.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedFile && (
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="gap-1.5"
                    >
                      <FileUp aria-hidden="true" className="size-3.5" />
                      Chọn tệp khác
                    </Button>
                  )}
                  {annotatedDrafts.length > 0 && !isExtracting && (
                    <Button
                      type="button"
                      variant="text"
                      size="sm"
                      onClick={() => setUploadPanelExpanded(false)}
                      className="gap-1"
                    >
                      <span>Thu gọn</span>
                      <ChevronUp aria-hidden="true" className="size-4" />
                    </Button>
                  )}
                </div>
              </div>

              {!parsedDoc ? (
                <ButtonPrimitive
                  type="button"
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
                    "w-full border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isDraggingOver
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-primary/50 bg-muted/40",
                  )}
                >
                  {parseDocMutation.isPending ? (
                    <div className="flex flex-col items-center gap-3">
                      <Progress.Circular size="md" />
                      <p className="text-sm font-semibold text-foreground">
                        Đang kiểm tra bảo mật &amp; đọc cấu trúc tài liệu…
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2.5">
                      <FileUp aria-hidden="true" className="size-7 text-primary" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Kéo thả tệp vào đây hoặc nhấn để chọn tệp
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Hỗ trợ Word (.docx), Excel (.xlsx), CSV (.csv), PDF &amp; PDF scan (.pdf),
                          Ảnh chụp (.png, .jpg, .webp) — tối đa 10 MB
                        </p>
                      </div>
                    </div>
                  )}
                </ButtonPrimitive>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-muted/50 border border-border/70 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      {parsedDoc.detectedFormat === "xlsx" || parsedDoc.detectedFormat === "csv" ? (
                        <FileSpreadsheet
                          aria-hidden="true"
                          className="size-5 text-primary shrink-0 mt-0.5"
                        />
                      ) : (
                        <FileText
                          aria-hidden="true"
                          className="size-5 text-primary shrink-0 mt-0.5"
                        />
                      )}
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-foreground">
                            {selectedFile?.name}
                          </p>
                          <Badge variant="secondary" size="sm">
                            {parsedDoc.detectedFormat.toUpperCase()}
                          </Badge>
                          {parsedDoc.answerKeyText && (
                            <Badge variant="success" size="sm">
                              Đã tách sẵn bảng đáp án
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {parsedDoc.blocks.length} đoạn/dòng dữ liệu · Ước tính ~
                          {parsedDoc.estimatedItemCount} câu hỏi ·{" "}
                          {(parsedDoc.totalChars / 1000).toFixed(1)}k ký tự
                        </p>
                      </div>
                    </div>

                    {parsedDoc.sheetNames.length > 1 && (
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-muted-foreground tabular-nums">
                          Trang tính đang chọn ({selectedSheets.length}/
                          {parsedDoc.sheetNames.length})
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {parsedDoc.sheetNames.map((sheet) => {
                            const active = selectedSheets.includes(sheet);
                            return (
                              <Chip
                                key={sheet}
                                variant="filter"
                                selected={active}
                                onClick={() => void handleToggleSheet(sheet)}
                                className="shrink-0"
                              >
                                {sheet}
                              </Chip>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {parsedDoc.warnings.length > 0 && (
                    <div className="px-4 py-3 rounded-xl bg-muted border border-border border-s-2 border-s-warning space-y-1">
                      {parsedDoc.warnings.map((w, idx) => (
                        <p
                          key={idx}
                          className="text-xs font-medium text-warning-text flex items-center gap-2"
                        >
                          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                          <span>{w}</span>
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                    <div className="md:col-span-5 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-foreground">
                          Bộ câu hỏi đích
                        </span>
                        <Button
                          type="button"
                          variant="text"
                          size="xs"
                          onClick={() => setShowInlineCreateBank((v) => !v)}
                        >
                          + Tạo mới
                        </Button>
                      </div>
                      {showInlineCreateBank ? (
                        <div className="flex gap-2">
                          <Input
                            value={newBankTitle}
                            onChange={(e) => setNewBankTitle(e.target.value)}
                            placeholder="Tên bộ câu hỏi mới…"
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            variant="outlined"
                            size="sm"
                            onClick={handleInlineCreateBank}
                            disabled={createBankMutation.isPending || !newBankTitle.trim()}
                          >
                            Tạo
                          </Button>
                        </div>
                      ) : (
                        <Select.Root
                          value={effectiveBankId}
                          onValueChange={(v) => setTargetBankId(v ?? "")}
                        >
                          <Select.Trigger>
                            <Select.Value placeholder="Chọn bộ câu hỏi đích…" />
                          </Select.Trigger>
                          <Select.Content>
                            {banks.map((b) => (
                              <Select.Item key={b.id} value={b.id}>
                                {b.title} ({b.questions.length} câu hiện có)
                              </Select.Item>
                            ))}
                          </Select.Content>
                        </Select.Root>
                      )}
                    </div>

                    <div className="md:col-span-4 space-y-1.5">
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5 tabular-nums">
                        <Layers aria-hidden="true" className="size-3.5 text-primary" />
                        <span>Phạm vi xử lý (tổng {parsedDoc.blocks.length} đoạn/dòng)</span>
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={parsedDoc.blocks.length}
                          value={scopeStartBlock}
                          onChange={(e) => setScopeStartBlock(Number(e.target.value) || 1)}
                          aria-label="Từ đoạn/dòng"
                        />
                        <Input
                          type="number"
                          min={scopeStartBlock}
                          max={parsedDoc.blocks.length}
                          value={scopeEndBlock}
                          onChange={(e) =>
                            setScopeEndBlock(Number(e.target.value) || parsedDoc.blocks.length)
                          }
                          aria-label="Đến đoạn/dòng"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      {isExtracting ? (
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={() => abortControllerRef.current?.abort()}
                          className="w-full gap-2"
                        >
                          <Square aria-hidden="true" className="size-4" />
                          Dừng trích xuất
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="filled"
                          onClick={handleStartExtraction}
                          className="w-full gap-2"
                        >
                          <Sparkles aria-hidden="true" className="size-4" />
                          Trích xuất bằng AI
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Live Streaming Progress Bar */}
          {isExtracting && (
            <div className="p-4 rounded-xl bg-muted/50 border border-border/70 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                <span className="text-foreground">
                  Đang xử lý: {activeChunkLabel || "Khởi tạo…"} ({completedChunks}/{totalChunks}{" "}
                  phần)
                </span>
                <span className="text-primary">{progressPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-primary transition-[width,background-color] duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Partial Failure Recovery Banner */}
          {failedChunks.length > 0 && (
            <div className="p-4 rounded-xl bg-muted border border-border border-s-2 border-s-destructive space-y-2.5">
              <p className="text-xs font-semibold text-destructive flex items-center gap-1.5">
                <XCircle aria-hidden="true" className="size-4" />
                <span>
                  Có {failedChunks.length} phần xử lý thất bại (các phần khác vẫn được giữ nguyên):
                </span>
              </p>
              <div className="divide-y divide-border/60 rounded-lg border border-border/70 bg-card overflow-hidden">
                {failedChunks.map((fc) => (
                  <div
                    key={fc.chunkIndex}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="text-xs">
                      <span className="font-semibold text-foreground">{fc.label}</span>
                      <span className="text-muted-foreground ml-2">{fc.error}</span>
                    </div>
                    <Button
                      type="button"
                      variant="outlined"
                      size="xs"
                      disabled={retryingChunkIdx === fc.chunkIndex}
                      onClick={() => void handleRetryFailedChunk(fc)}
                      className="gap-1 shrink-0"
                    >
                      <RotateCcw aria-hidden="true" className="size-3.5" />
                      Thử lại phần này
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Step 2: Compact Master-Detail Review Table / Card Toggle */}
        {annotatedDrafts.length > 0 && (
          <section className="rounded-2xl bg-card border border-border/80 overflow-hidden">
            <div className="p-5 space-y-3.5">
              {/* Top Triage Header */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5">
                  {(
                    [
                      { key: "ALL", label: `Tất cả (${stats.total})` },
                      { key: "VALID", label: `Hợp lệ (${stats.valid + stats.warning})` },
                      { key: "WARNING", label: `Cảnh báo (${stats.warning})` },
                      { key: "ERROR", label: `Lỗi cần sửa (${stats.error})` },
                    ] as Array<{ key: FilterTab; label: string }>
                  ).map((tab) => (
                    <Chip
                      key={tab.key}
                      variant="filter"
                      selected={filterTab === tab.key}
                      onClick={() => setFilterTab(tab.key)}
                      className="shrink-0"
                    >
                      {tab.label}
                    </Chip>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {stats.error > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={handleOpenFirstError}
                      className="gap-1.5"
                    >
                      <Wrench aria-hidden="true" className="size-3.5" />
                      Sửa ngay {stats.error} câu lỗi
                    </Button>
                  )}

                  <div className="inline-flex items-center rounded-xl border border-border/70 bg-muted p-0.5 gap-0.5">
                    <Button
                      type="button"
                      size="xs"
                      variant={viewMode === "TABLE" ? "tonal" : "text"}
                      onClick={() => setViewMode("TABLE")}
                      className="gap-1"
                    >
                      <List aria-hidden="true" className="size-3.5" />
                      Bảng gọn
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={viewMode === "CARDS" ? "tonal" : "text"}
                      onClick={() => setViewMode("CARDS")}
                      className="gap-1"
                    >
                      <LayoutGrid aria-hidden="true" className="size-3.5" />
                      Thẻ nhanh
                    </Button>
                  </div>
                </div>
              </div>

              {/* Search + Contextual Bulk Actions Bar */}
              <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="flex-1 max-w-md">
                  <Input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm nhanh theo câu hỏi, đáp án, chủ đề…"
                    aria-label="Tìm nhanh câu hỏi đã trích xuất"
                    startAdornment={
                      <Search aria-hidden="true" className="size-4 text-muted-foreground" />
                    }
                  />
                </div>

                {stats.selectedTotal > 0 && (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-muted border border-border/70">
                    <span className="text-xs font-semibold text-foreground tabular-nums">
                      Đang chọn {stats.selectedTotal} câu:
                    </span>
                    <div className="w-36">
                      <Select.Root
                        value=""
                        onValueChange={(v) => {
                          if (v) handleBulkDifficultyChange(v as QuestionDifficultyValue);
                        }}
                      >
                        <Select.Trigger className="h-8 text-xs">
                          <Select.Value placeholder="Đổi độ khó" />
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="EASY">Đặt: Dễ</Select.Item>
                          <Select.Item value="MEDIUM">Đặt: Trung bình</Select.Item>
                          <Select.Item value="HARD">Đặt: Khó</Select.Item>
                        </Select.Content>
                      </Select.Root>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="outlined"
                      onClick={() => setShowBulkTopicBar((v) => !v)}
                      className="gap-1"
                    >
                      <Tag aria-hidden="true" className="size-3.5" />
                      Gắn chủ đề
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="text"
                      onClick={handleBulkDeleteSelected}
                      className="gap-1 text-destructive"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      Xóa
                    </Button>
                  </div>
                )}
              </div>

              {showBulkTopicBar && stats.selectedTotal > 0 && (
                <div className="flex items-center gap-2 p-3 rounded-xl bg-muted border border-border/70 max-w-md">
                  <Input
                    value={bulkTopicInput}
                    onChange={(e) => setBulkTopicInput(e.target.value)}
                    placeholder="Nhập tên chủ đề muốn áp dụng hàng loạt…"
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outlined"
                    onClick={handleBulkApplyTopic}
                    disabled={!bulkTopicInput.trim()}
                  >
                    Áp dụng
                  </Button>
                </div>
              )}
            </div>

            {/* VIEW 1: COMPACT SCANNABLE TABLE (DEFAULT) */}
            {viewMode === "TABLE" ? (
              <div className="border-t border-border/70 overflow-x-auto">
                <Table>
                  <Table.Header className="bg-muted/80">
                    <Table.Row className="text-xs border-b border-border/70">
                      <Table.Head className="w-10">
                        <Checkbox
                          checked={allFilteredSelected}
                          onCheckedChange={(c) => handleToggleSelectAllFiltered(Boolean(c))}
                          aria-label="Chọn tất cả dòng đang hiển thị"
                        />
                      </Table.Head>
                      <Table.Head className="w-12">#</Table.Head>
                      <Table.Head className="w-32">Trạng thái</Table.Head>
                      <Table.Head>Nội dung câu hỏi &amp; đáp án đúng</Table.Head>
                      <Table.Head className="w-36">Loại / độ khó</Table.Head>
                      <Table.Head className="w-40">Chủ đề</Table.Head>
                      <Table.Head className="w-24 text-right">Thao tác</Table.Head>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {filteredDrafts.map((draft, idx) => {
                      const hasErr = draft.validationErrors.length > 0;
                      const hasWarn =
                        !hasErr &&
                        (draft.warnings.length > 0 ||
                          draft.confidence === "LOW" ||
                          Boolean(draft.duplicateWarning));
                      const correctOpts = draft.options.filter((o) => o.isCorrect);

                      return (
                        <Table.Row
                          key={draft.tempId}
                          onClick={() => setEditingTempId(draft.tempId)}
                          className={cn(
                            "cursor-pointer text-xs transition-colors hover:bg-muted/40",
                            hasErr && "bg-destructive/5",
                            hasWarn && "bg-warning/5",
                          )}
                        >
                          <Table.Cell className="align-top" onClick={(e) => e.stopPropagation()}>
                            <Checkbox
                              checked={draft.selected}
                              onCheckedChange={(c) =>
                                setDrafts((prev) =>
                                  prev.map((d) =>
                                    d.tempId === draft.tempId ? { ...d, selected: Boolean(c) } : d,
                                  ),
                                )
                              }
                              aria-label={`Chọn câu ${idx + 1}`}
                            />
                          </Table.Cell>
                          <Table.Cell className="align-top font-semibold text-muted-foreground tabular-nums">
                            {idx + 1}
                          </Table.Cell>
                          <Table.Cell className="align-top">
                            {hasErr ? (
                              <Badge variant="destructive" size="sm">
                                <XCircle aria-hidden="true" className="size-3 mr-1" />
                                Lỗi ({draft.validationErrors.length})
                              </Badge>
                            ) : hasWarn ? (
                              <Badge variant="warning" size="sm">
                                <AlertTriangle aria-hidden="true" className="size-3 mr-1" />
                                Cảnh báo
                              </Badge>
                            ) : (
                              <Badge variant="success" size="sm">
                                <CheckCircle2 aria-hidden="true" className="size-3 mr-1" />
                                Hợp lệ
                              </Badge>
                            )}
                            {draft.sourceRef && (
                              <div className="text-xs text-muted-foreground mt-1">
                                {draft.sourceRef}
                              </div>
                            )}
                          </Table.Cell>
                          <Table.Cell className="align-top space-y-1.5 max-w-xl">
                            <p className="font-semibold text-foreground line-clamp-2">
                              {draft.text || "(Chưa có nội dung)"}
                            </p>
                            {hasErr ? (
                              <p className="text-xs font-medium text-destructive">
                                {draft.validationErrors[0]}
                              </p>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {correctOpts.map((opt, oIdx) => (
                                  <span
                                    key={oIdx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-success/10 text-success border border-success/25 text-xs font-medium"
                                  >
                                    <Check aria-hidden="true" className="size-3 shrink-0" />
                                    <span className="max-w-55 truncate">{opt.optionText}</span>
                                  </span>
                                ))}
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  ({draft.options.length} lựa chọn)
                                </span>
                              </div>
                            )}
                            {draft.duplicateWarning && (
                              <p className="text-xs font-medium text-warning-text flex items-center gap-1.5">
                                <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                                <span>{draft.duplicateWarning}</span>
                              </p>
                            )}
                          </Table.Cell>
                          <Table.Cell className="align-top space-y-1">
                            <div className="font-medium text-foreground">
                              {getQuestionTypeLabel(draft.questionType)}
                            </div>
                            <Badge
                              variant={
                                draft.difficulty === "EASY"
                                  ? "success"
                                  : draft.difficulty === "HARD"
                                    ? "destructive"
                                    : "warning"
                              }
                              size="sm"
                            >
                              {getDifficultyLabel(draft.difficulty)}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell className="align-top">
                            <span className="text-muted-foreground line-clamp-2">
                              {draft.topic || "Tổng quan"}
                            </span>
                          </Table.Cell>
                          <Table.Cell
                            className="align-top text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <IconButton
                                type="button"
                                variant="standard"
                                size="xs"
                                aria-label="Sửa câu hỏi"
                                onClick={() => setEditingTempId(draft.tempId)}
                              >
                                <Pencil aria-hidden="true" className="size-3.5" />
                              </IconButton>
                              <IconButton
                                type="button"
                                variant="standard"
                                size="xs"
                                aria-label="Xóa câu hỏi"
                                onClick={() =>
                                  setDrafts((prev) => prev.filter((d) => d.tempId !== draft.tempId))
                                }
                                className="text-destructive"
                              >
                                <Trash2 aria-hidden="true" className="size-3.5" />
                              </IconButton>
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      );
                    })}
                  </Table.Body>
                </Table>
              </div>
            ) : (
              /* VIEW 2: VISUAL SCAN CARDS */
              <div className="p-5 pt-0 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredDrafts.map((draft, idx) => {
                  const hasErr = draft.validationErrors.length > 0;
                  return (
                    <ButtonPrimitive
                      type="button"
                      key={draft.tempId}
                      onClick={() => setEditingTempId(draft.tempId)}
                      className={cn(
                        "w-full text-left p-4 rounded-xl border bg-muted/40 cursor-pointer space-y-2.5 hover:bg-muted/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        hasErr ? "border-destructive/50" : "border-border/70 hover:border-border",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                            #{idx + 1}
                          </span>
                          <Badge variant={hasErr ? "destructive" : "success"} size="sm">
                            {hasErr ? "Cần sửa lỗi" : "Hợp lệ"}
                          </Badge>
                          <Badge variant="muted" size="sm">
                            {getDifficultyLabel(draft.difficulty)}
                          </Badge>
                        </div>
                        <span className="text-xs font-medium text-primary">Chỉnh sửa</span>
                      </div>
                      <p className="text-sm font-semibold text-foreground line-clamp-2">
                        {draft.text}
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 w-full">
                        {draft.options.map((opt, oIdx) => (
                          <div
                            key={oIdx}
                            className={cn(
                              "px-2.5 py-1.5 rounded-lg text-xs border truncate",
                              opt.isCorrect
                                ? "bg-success/10 border-success/30 text-success font-medium"
                                : "bg-card border-border/70 text-muted-foreground",
                            )}
                          >
                            {String.fromCharCode(65 + oIdx)}. {opt.optionText}
                          </div>
                        ))}
                      </div>
                    </ButtonPrimitive>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Non-Overlapping Sticky Bottom Bar */}
        {annotatedDrafts.length > 0 && (
          <div className="sticky bottom-4 z-20 rounded-2xl bg-card/95 backdrop-blur border border-border shadow-md px-5 py-3.5 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-medium text-foreground flex items-center gap-2 flex-wrap tabular-nums">
              <span>
                Đã chọn{" "}
                <strong className="text-primary font-semibold">{stats.selectedValid}</strong> câu
                hỏi hợp lệ
              </span>
              {selectedBank && (
                <span className="text-xs text-muted-foreground">
                  → <strong className="text-foreground font-medium">{selectedBank.title}</strong>
                </span>
              )}
              {stats.selectedInvalid > 0 && (
                <Badge variant="destructive" size="sm">
                  {stats.selectedInvalid} câu đang chọn còn lỗi
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outlined"
                size="sm"
                onClick={handleExportJson}
                disabled={stats.selectedValid === 0}
                className="gap-1.5"
              >
                <Download aria-hidden="true" className="size-4" />
                Xuất JSON
              </Button>

              <Button
                type="button"
                variant="outlined"
                size="sm"
                onClick={() => void handleExportExcel()}
                disabled={stats.selectedValid === 0 || exportExcelMutation.isPending}
                className="gap-1.5"
              >
                <FileSpreadsheet aria-hidden="true" className="size-4" />
                Xuất Excel (.xlsx)
              </Button>

              <Button
                type="button"
                variant="filled"
                size="sm"
                onClick={() => setSaveDialogOpen(true)}
                disabled={stats.selectedValid === 0 || bulkAddMutation.isPending}
                className="gap-1.5"
              >
                <Save aria-hidden="true" className="size-4" />
                {`Lưu ${stats.selectedValid} câu vào bộ câu hỏi`}
              </Button>
            </div>
          </div>
        )}
      </main>

      {/* Smart Multi-Bank Distribution & Save Dialog */}
      <SmartSaveBanksDialog
        open={saveDialogOpen}
        onOpenChange={setSaveDialogOpen}
        banks={banks}
        defaultBankId={effectiveBankId}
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
