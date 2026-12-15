"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  EssayGradingMode,
  ItemType,
  LearningItemRevisionStatus,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import { type QuestionBank } from "@/gen/assessment/v1/assessment_pb";
import { Dialog } from "@/components/ui/Dialog";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { RadioGroup, RadioItem } from "@/components/ui/RadioGroup";
import { Textarea } from "@/components/ui/Textarea";
import { VideoUploadWidget } from "@/components/course/VideoUploadWidget";
import { SubtitleTracksManager } from "@/components/course/SubtitleTracksManager";
import type { SubtitleTrackItem } from "@/lib/subtitle_languages";
import { InVideoQuizEditor, type InVideoQuizItem } from "@/components/course/InVideoQuizEditor";
import { MarkdownDocumentEditor } from "@/components/course/MarkdownDocumentEditor";
import type { LearningItemPayload } from "../../hooks/useCourseBuilder";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/utils";

import {
  Code,
  Eye,
  FileText,
  HelpCircle,
  Video as VideoIcon,
  Users,
  AlertTriangle,
  FileCode,
  Terminal,
  Award,
  Pencil,
  Plus,
  Trash2,
  Lock,
} from "lucide-react";

/** Decode double-encoded JSON strings (e.g. '"[...]"' → '[...]') */
function normalizeJson(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  try {
    let parsed = JSON.parse(raw);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    return typeof parsed === "object" ? JSON.stringify(parsed, null, 2) : raw;
  } catch {
    return raw;
  }
}

export interface RubricCriterionItem {
  criteriaId: string;
  title: string;
  maxScore: number;
  description: string;
}

const DEFAULT_EMPTY_RUBRIC: RubricCriterionItem[] = [
  {
    criteriaId: "c1",
    title: "",
    maxScore: 10,
    description: "",
  },
];

function safeParseRubricJson(jsonStr: string | undefined): RubricCriterionItem[] | null {
  if (!jsonStr || !jsonStr.trim()) return null;
  try {
    let parsed = JSON.parse(jsonStr);
    if (typeof parsed === "string") parsed = JSON.parse(parsed);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((item, idx) => ({
        criteriaId: String(item.criteria_id || item.criteriaId || item.id || `c${idx + 1}`),
        title: String(item.title || ""),
        maxScore:
          typeof item.max_score === "number" && !Number.isNaN(item.max_score)
            ? item.max_score
            : typeof item.maxScore === "number" && !Number.isNaN(item.maxScore)
              ? item.maxScore
              : Number(item.max_score || item.maxScore) || 10,
        description: String(item.description || ""),
      }));
    }
  } catch {
    return null;
  }
  return null;
}

function parseRubricJsonWithFallback(jsonStr: string | undefined): RubricCriterionItem[] {
  const result = safeParseRubricJson(jsonStr);
  return result && result.length > 0 ? result : DEFAULT_EMPTY_RUBRIC;
}

interface LearningItemFormModalProps {
  courseId: string;
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (payload: LearningItemPayload) => Promise<boolean>;
  questionBanks: QuestionBank[];
  initialData?: Partial<LearningItemPayload> & { id?: string };
  isEdit?: boolean;
  isPublished?: boolean;
  pendingRevision?: LearningItemRevision | null;
  saving: boolean;
}

export function LearningItemFormModal({
  courseId,
  isOpen,
  onClose,
  onSubmit,
  questionBanks,
  initialData,
  isEdit = false,
  isPublished = false,
  pendingRevision = null,
  saving,
}: LearningItemFormModalProps) {
  const isGradingLocked = isEdit && isPublished;
  const [itemTitle, setItemTitle] = useState(initialData?.title || "");
  const [itemType, setItemType] = useState<ItemType>(initialData?.type || ItemType.VIDEO);
  const [itemMinutes, setItemMinutes] = useState(initialData?.estimatedMinutes || 10);

  // Video fields
  const [videoUrl, setVideoUrl] = useState(initialData?.videoUrl || "");
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrackItem[]>(
    initialData?.subtitleTracks || [],
  );
  const [inVideoQuizzes, setInVideoQuizzes] = useState<InVideoQuizItem[]>(
    initialData?.inVideoQuizzes || [],
  );

  // Reading / Instructions fields
  const [readingMarkdown, setReadingMarkdown] = useState(initialData?.readingMarkdown || "");

  // Lab fields
  const [labLanguage, setLabLanguage] = useState(initialData?.language || "python");
  const [labStarterCode, setLabStarterCode] = useState(
    initialData?.starterCode || "# Starter code for lab\ndef solution(a, b):\n    return a + b\n",
  );
  const [labTestCasesJson, setLabTestCasesJson] = useState(
    normalizeJson(initialData?.testCasesJson, '[\n  {"input": "1, 2", "expected": "3"}\n]'),
  );

  // Quiz Matrix fields
  const [quizBankId, setQuizBankId] = useState(initialData?.quizBankId || "");
  const [quizTimeLimit, setQuizTimeLimit] = useState<string | number>(
    initialData?.quizTimeLimit ?? "45",
  );
  const [quizPassingThreshold, setQuizPassingThreshold] = useState<string | number>(
    initialData?.quizPassingThreshold ?? "80",
  );
  const [quizEasyCount, setQuizEasyCount] = useState<string | number>(
    initialData?.quizEasyCount ?? "4",
  );
  const [quizMediumCount, setQuizMediumCount] = useState<string | number>(
    initialData?.quizMediumCount ?? "4",
  );
  const [quizHardCount, setQuizHardCount] = useState<string | number>(
    initialData?.quizHardCount ?? "2",
  );
  const [quizMaxAttempts, setQuizMaxAttempts] = useState<string | number>(
    initialData?.quizMaxAttempts ?? "3",
  );
  const [quizCooldownHours, setQuizCooldownHours] = useState<string | number>(
    initialData?.quizCooldownHours ?? "8",
  );

  // Peer review / Essay fields
  const [essayGradingMode, setEssayGradingMode] = useState<EssayGradingMode>(() =>
    initialData?.essayGradingMode === EssayGradingMode.INSTRUCTOR_ONLY
      ? EssayGradingMode.INSTRUCTOR_ONLY
      : EssayGradingMode.PEER_REVIEW,
  );
  const [requiredPeerReviews, setRequiredPeerReviews] = useState<number>(
    () => initialData?.requiredPeerReviews || 3,
  );
  const [coldStartHours, setColdStartHours] = useState<number>(
    () => initialData?.coldStartHours || 48,
  );
  const [essayResubmissions, setEssayResubmissions] = useState<string | number>(() => {
    if (initialData?.essayMaxAttempts != null) {
      return Math.max(0, Number(initialData.essayMaxAttempts) - 1);
    }
    return "2";
  });
  const [rubricItems, setRubricItems] = useState<RubricCriterionItem[]>(() =>
    parseRubricJsonWithFallback(initialData?.rubricCriteriaJson),
  );
  const [peerError, setPeerError] = useState("");
  const [peerRubricJson, setPeerRubricJson] = useState(
    () =>
      initialData?.rubricCriteriaJson ||
      JSON.stringify(
        parseRubricJsonWithFallback(initialData?.rubricCriteriaJson).map((u) => ({
          criteria_id: u.criteriaId,
          title: u.title,
          max_score: u.maxScore,
          description: u.description,
        })),
        null,
        2,
      ),
  );

  const updateRubricItems = (items: RubricCriterionItem[]) => {
    setRubricItems(items);
    const jsonOutput = JSON.stringify(
      items.map((it) => ({
        criteria_id: it.criteriaId,
        title: it.title,
        max_score: Number.isFinite(Number(it.maxScore)) ? Number(it.maxScore) : 0,
        description: it.description,
      })),
      null,
      2,
    );
    setPeerRubricJson(jsonOutput);
    setPeerError("");
  };

  const handleUpdateRubricCriterion = (
    idx: number,
    field: keyof RubricCriterionItem,
    value: string | number,
  ) => {
    const updated = rubricItems.map((item, i) => (i === idx ? { ...item, [field]: value } : item));
    updateRubricItems(updated);
  };

  const handleAddRubricCriterion = () => {
    const maxNum = rubricItems.reduce((max, it) => {
      const match = it.criteriaId.match(/^c(\d+)$/);
      return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 0);
    const nextId = `c${Math.max(maxNum, rubricItems.length) + 1}`;
    const newItem: RubricCriterionItem = {
      criteriaId: nextId,
      title: "",
      maxScore: 10,
      description: "",
    };
    updateRubricItems([...rubricItems, newItem]);
  };

  const handleRemoveRubricCriterion = (idx: number) => {
    if (rubricItems.length <= 1) return;
    updateRubricItems(rubricItems.filter((_, i) => i !== idx));
  };

  const totalRubricScore = rubricItems.reduce((acc, curr) => acc + (Number(curr.maxScore) || 0), 0);

  useEffect(() => {
    if (initialData) {
      setItemTitle(initialData.title || "");
      setItemType(initialData.type || ItemType.VIDEO);
      setItemMinutes(initialData.estimatedMinutes || 10);
      setVideoUrl(initialData.videoUrl || "");
      setSubtitleTracks(initialData.subtitleTracks || []);
      setInVideoQuizzes(initialData.inVideoQuizzes || []);
      setReadingMarkdown(initialData.readingMarkdown || "");
      setLabLanguage(initialData.language || "python");
      setLabStarterCode(
        initialData.starterCode ||
          "# Starter code for lab\ndef solution(a, b):\n    return a + b\n",
      );
      setLabTestCasesJson(
        normalizeJson(initialData.testCasesJson, '[\n  {"input": "1, 2", "expected": "3"}\n]'),
      );
      setQuizBankId(initialData.quizBankId || "");
      setQuizTimeLimit(initialData.quizTimeLimit ?? 45);
      setQuizPassingThreshold(initialData.quizPassingThreshold ?? 80);
      setQuizEasyCount(initialData.quizEasyCount ?? 4);
      setQuizMediumCount(initialData.quizMediumCount ?? 4);
      setQuizHardCount(initialData.quizHardCount ?? 2);
      setQuizMaxAttempts(initialData.quizMaxAttempts ?? 3);
      setQuizCooldownHours(initialData.quizCooldownHours ?? 8);
      setEssayGradingMode(
        initialData.essayGradingMode === EssayGradingMode.INSTRUCTOR_ONLY
          ? EssayGradingMode.INSTRUCTOR_ONLY
          : EssayGradingMode.PEER_REVIEW,
      );
      setRequiredPeerReviews(initialData.requiredPeerReviews || 3);
      setColdStartHours(initialData.coldStartHours || 48);
      setEssayResubmissions(
        initialData.essayMaxAttempts != null
          ? Math.max(0, Number(initialData.essayMaxAttempts) - 1)
          : 2,
      );
      const parsedRubrics = parseRubricJsonWithFallback(initialData.rubricCriteriaJson);
      setRubricItems(parsedRubrics);
      setPeerRubricJson(
        initialData.rubricCriteriaJson ||
          JSON.stringify(
            parsedRubrics.map((u) => ({
              criteria_id: u.criteriaId,
              title: u.title,
              max_score: u.maxScore,
              description: u.description,
            })),
            null,
            2,
          ),
      );
    }
  }, [initialData, isOpen]);

  const [labError, setLabError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLabError("");
    setPeerError("");

    // ── Lab validation & auto-hidden (skip when grading is locked on PUBLISHED) ──
    let finalTestCasesJson = labTestCasesJson;
    if (itemType === ItemType.AUTO_GRADED_LAB && !isGradingLocked) {
      try {
        let testCases = JSON.parse(labTestCasesJson);
        if (!Array.isArray(testCases)) {
          setLabError("Test cases phải là một mảng JSON hợp lệ.");
          return;
        }
        if (testCases.length < 3) {
          setLabError(
            `Cần ít nhất 3 test cases (hiện có ${testCases.length}). Thêm test case để đảm bảo chất lượng chấm bài.`,
          );
          return;
        }
        // Auto-assign hidden: if GV didn't mark any as hidden, auto-hide the last ~1/3
        const hasAnyHidden = testCases.some((tc: { is_hidden?: boolean }) => tc.is_hidden === true);
        if (!hasAnyHidden) {
          const hiddenStartIndex = Math.ceil((testCases.length * 2) / 3); // last ~1/3
          testCases = testCases.map((tc: Record<string, unknown>, i: number) => ({
            ...tc,
            is_hidden: i >= hiddenStartIndex,
          }));
        }
        finalTestCasesJson = JSON.stringify(testCases, null, 2);
        setLabTestCasesJson(finalTestCasesJson);
      } catch {
        setLabError("Test cases JSON không hợp lệ. Vui lòng kiểm tra lại cú pháp.");
        return;
      }
    }

    // ── Bài tập tự luận validation (skip when grading is locked on PUBLISHED) ──
    if (itemType === ItemType.PEER_REVIEW && !isGradingLocked) {
      const resubStr = String(essayResubmissions).trim();
      if (resubStr === "") {
        setPeerError("Số lượt nộp lại không được để trống (nhập 0 nếu không cho nộp lại).");
        return;
      }
      const resubNum = Number(resubStr);
      if (!Number.isInteger(resubNum) || resubNum < 0) {
        setPeerError(
          "Số lượt nộp lại phải là số nguyên từ 0 trở lên (nhập 0 nếu không cho nộp lại).",
        );
        return;
      }
      if (resubNum > 50) {
        setPeerError("Số lượt nộp lại không được vượt quá 50 lần.");
        return;
      }

      // Kiểm tra tối thiểu 1 tiêu chí Rubric và không được để trống
      if (!rubricItems || rubricItems.length === 0) {
        setPeerError("Bài tập tự luận bắt buộc phải có ít nhất 1 tiêu chí Rubric đánh giá.");
        return;
      }
      for (let i = 0; i < rubricItems.length; i++) {
        const item = rubricItems[i];
        if (!item.title || !item.title.trim()) {
          setPeerError(`Tiêu chí #${i + 1} chưa có tên tiêu đề. Tên tiêu chí không được để trống.`);
          return;
        }
        const scoreNum = Number(item.maxScore);
        if (!Number.isFinite(scoreNum) || scoreNum <= 0) {
          setPeerError(
            `Điểm tối đa của tiêu chí #${i + 1} ('${item.title.trim()}') phải là số lớn hơn 0.`,
          );
          return;
        }
      }
    }

    const payload: LearningItemPayload = {
      lessonId: initialData?.lessonId || "",
      title: itemTitle,
      type: itemType,
      estimatedMinutes: itemMinutes,
      videoUrl,
      subtitleTracks,
      inVideoQuizzes,
      readingMarkdown,
      starterCode: labStarterCode,
      testCasesJson: finalTestCasesJson,
      language: labLanguage,
      rubricCriteriaJson: itemType === ItemType.PEER_REVIEW ? peerRubricJson : "",
      essayGradingMode:
        itemType === ItemType.PEER_REVIEW ? essayGradingMode : EssayGradingMode.UNSPECIFIED,
      requiredPeerReviews: itemType === ItemType.PEER_REVIEW ? requiredPeerReviews : 3,
      coldStartHours: itemType === ItemType.PEER_REVIEW ? coldStartHours : 48,
      essayMaxAttempts:
        itemType === ItemType.PEER_REVIEW
          ? Math.max(1, Math.floor(Number(essayResubmissions)) + 1)
          : 3,
      quizBankId,
      quizTimeLimit,
      quizPassingThreshold,
      quizEasyCount,
      quizMediumCount,
      quizHardCount,
      quizMaxAttempts,
      quizCooldownHours,
    };

    const success = await onSubmit(payload);
    if (success) {
      onClose();
    }
  };

  const isWideModal =
    itemType === ItemType.VIDEO ||
    itemType === ItemType.READING ||
    itemType === ItemType.PEER_REVIEW;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <Dialog.Content
        size={isWideModal ? "2xl" : "xl"}
        className={cn(
          "max-h-[94vh] flex flex-col p-6 rounded-2xl bg-card border border-border transition",
          isWideModal ? "max-w-6xl w-[95vw]" : "max-w-2xl",
        )}
      >
        <Dialog.Header className="pb-3 border-b border-border/60">
          <div className="flex items-start justify-between gap-3 pe-8">
            <div className="space-y-1 min-w-0">
              <Dialog.Title className="text-lg font-bold flex items-center gap-2">
                <Pencil className="size-4.5 text-primary shrink-0" aria-hidden="true" />
                <span>{isEdit ? "Chỉnh sửa Học liệu" : "Tạo Học liệu mới"}</span>
              </Dialog.Title>
              <Dialog.Description className="text-xs text-muted-foreground">
                Thiết lập nội dung bài học, thời lượng dự kiến và cấu hình đánh giá.
              </Dialog.Description>
            </div>
            {isEdit && initialData?.id && (
              <Button
                variant="outlined"
                size="xs"
                render={
                  <Link
                    href={`/learn/${courseId}?itemId=${initialData.id}&preview=true`}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
                className="shrink-0"
              >
                <Eye className="size-3.5" aria-hidden="true" />
                <span>Xem trước</span>
              </Button>
            )}
          </div>
        </Dialog.Header>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="space-y-4 py-4 overflow-y-auto overscroll-contain pe-1 flex-1">
            {isGradingLocked && (
              <div className="px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-warning text-xs space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="font-semibold text-foreground flex items-center gap-1.5">
                    <Lock className="size-3.5 text-warning-text shrink-0" aria-hidden="true" />
                    <span>Khóa học đã xuất bản — Sửa nội dung sẽ gửi kiểm duyệt</span>
                  </div>
                  {pendingRevision?.status === LearningItemRevisionStatus.PENDING_REVIEW && (
                    <span className="text-xs font-medium text-warning-text">
                      Đang sửa từ bản đề xuất chờ duyệt
                    </span>
                  )}
                </div>
                <p className="text-muted-foreground leading-relaxed">
                  Loại học liệu và cấu hình chấm điểm đã khóa. Bạn vẫn có thể cập nhật tiêu đề, thời
                  lượng, video/phụ đề, câu hỏi trong video, bài đọc và code mẫu.
                </p>
              </div>
            )}

            {/* Common fields */}
            <div>
              <label
                htmlFor="itemTitle"
                className="block text-xs font-semibold text-foreground mb-1.5"
              >
                Tiêu đề học liệu *
              </label>
              <Input
                id="itemTitle"
                required
                value={itemTitle}
                onChange={(e) => setItemTitle(e.target.value)}
                placeholder="VD: Giới thiệu Tổng quan về Hệ thống"
                className="w-full text-sm font-medium"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Loại học liệu *
                </label>
                <Select
                  value={String(itemType)}
                  disabled={isGradingLocked}
                  onValueChange={(val) => {
                    if (!isGradingLocked) setItemType(Number(val) as ItemType);
                  }}
                >
                  <Select.Trigger className="w-full text-xs font-semibold">
                    <Select.Value>
                      {(() => {
                        switch (itemType) {
                          case ItemType.VIDEO:
                            return (
                              <span className="inline-flex items-center gap-2">
                                <VideoIcon className="size-3.5 text-primary shrink-0" />
                                <span>Bài giảng Video</span>
                              </span>
                            );
                          case ItemType.READING:
                            return (
                              <span className="inline-flex items-center gap-2">
                                <FileText
                                  className="size-3.5 text-primary shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Tài liệu Đọc</span>
                              </span>
                            );
                          case ItemType.PRACTICE_QUIZ:
                            return (
                              <span className="inline-flex items-center gap-2">
                                <HelpCircle
                                  className="size-3.5 text-warning-text shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Trắc nghiệm Luyện tập</span>
                              </span>
                            );
                          case ItemType.GRADED_QUIZ:
                            return (
                              <span className="inline-flex items-center gap-2">
                                <Award
                                  className="size-3.5 text-destructive shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Trắc nghiệm Tính điểm</span>
                              </span>
                            );
                          case ItemType.AUTO_GRADED_LAB:
                            return (
                              <span className="inline-flex items-center gap-2">
                                <Code
                                  className="size-3.5 text-success shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Thực hành Lập trình</span>
                              </span>
                            );
                          case ItemType.PEER_REVIEW:
                            return (
                              <span className="inline-flex items-center gap-2">
                                <Users
                                  className="size-3.5 text-tertiary shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Bài tập tự luận</span>
                              </span>
                            );
                          default:
                            return "Chọn loại học liệu";
                        }
                      })()}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value={String(ItemType.VIDEO)}>
                      <div className="flex items-center gap-2">
                        <VideoIcon className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>Bài giảng Video</span>
                      </div>
                    </Select.Item>
                    <Select.Item value={String(ItemType.READING)}>
                      <div className="flex items-center gap-2">
                        <FileText className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>Tài liệu Đọc</span>
                      </div>
                    </Select.Item>
                    <Select.Item value={String(ItemType.PRACTICE_QUIZ)}>
                      <div className="flex items-center gap-2">
                        <HelpCircle
                          className="size-3.5 text-warning-text shrink-0"
                          aria-hidden="true"
                        />
                        <span>Trắc nghiệm Luyện tập</span>
                      </div>
                    </Select.Item>
                    <Select.Item value={String(ItemType.GRADED_QUIZ)}>
                      <div className="flex items-center gap-2">
                        <Award className="size-3.5 text-destructive shrink-0" aria-hidden="true" />
                        <span>Trắc nghiệm Tính điểm</span>
                      </div>
                    </Select.Item>
                    <Select.Item value={String(ItemType.AUTO_GRADED_LAB)}>
                      <div className="flex items-center gap-2">
                        <Code className="size-3.5 text-success shrink-0" aria-hidden="true" />
                        <span>Thực hành Lập trình</span>
                      </div>
                    </Select.Item>
                    <Select.Item value={String(ItemType.PEER_REVIEW)}>
                      <div className="flex items-center gap-2">
                        <Users className="size-3.5 text-tertiary shrink-0" aria-hidden="true" />
                        <span>Bài tập tự luận</span>
                      </div>
                    </Select.Item>
                  </Select.Content>
                </Select>
              </div>

              <div>
                <label
                  htmlFor="itemMinutes"
                  className="block text-xs font-semibold text-foreground mb-1.5"
                >
                  Thời lượng ước tính (Phút)
                </label>
                <Input
                  id="itemMinutes"
                  type="number"
                  min={1}
                  value={itemMinutes}
                  onChange={(e) => setItemMinutes(Number(e.target.value) || 0)}
                  className="w-full text-xs font-medium tabular-nums"
                />
              </div>
            </div>

            {/* Video specific fields */}
            {itemType === ItemType.VIDEO && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start pt-1">
                {/* Left Column: Video & Subtitle Uploads */}
                <div className="lg:col-span-5 space-y-4 bg-surface-container-low/50 p-4 rounded-xl border border-border/70">
                  <div className="flex items-center gap-2 pb-1">
                    <VideoIcon className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <h4 className="text-xs font-bold text-foreground">
                      Tệp Video &amp; Phụ đề VTT
                    </h4>
                  </div>

                  <VideoUploadWidget
                    value={videoUrl}
                    onChange={(url) => setVideoUrl(url)}
                    folder="videos"
                    label="Video Bài giảng"
                    compact={true}
                  />

                  <SubtitleTracksManager
                    courseId={courseId}
                    videoUrl={videoUrl}
                    lessonTitle={itemTitle}
                    tracks={subtitleTracks}
                    onChange={setSubtitleTracks}
                  />
                </div>

                {/* Right Column: In-Video Quiz Builder */}
                <div className="lg:col-span-7">
                  <InVideoQuizEditor
                    videoUrl={videoUrl}
                    quizzes={inVideoQuizzes}
                    onChange={(updated) => setInVideoQuizzes(updated)}
                  />
                </div>
              </div>
            )}

            {/* Reading specific fields */}
            {itemType === ItemType.READING && (
              <div className="pt-1">
                <MarkdownDocumentEditor
                  id="readingMarkdown"
                  courseId={courseId}
                  value={readingMarkdown}
                  onChange={setReadingMarkdown}
                  label="Soạn thảo bài đọc (Markdown)"
                  placeholder="# Tiêu đề chính&#10;&#10;Nội dung bài viết... Bạn có thể dùng **in đậm**, *in nghiêng*, bảng Markdown, [liên kết](url) hoặc tải tệp Word (.docx) / PDF văn bản chuẩn ở trên."
                  emptyPreviewText="Xem trước bài viết sẽ hiển thị tại đây khi bạn nhập nội dung hoặc tải tệp lên…"
                />
              </div>
            )}

            {/* Lab specific fields */}
            {itemType === ItemType.AUTO_GRADED_LAB && (
              <div className="space-y-4 p-4 rounded-xl bg-surface-container-low/50 border border-border/70">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5">
                      <Code className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                      <span>Ngôn ngữ lập trình</span>
                    </label>
                    <Select
                      value={labLanguage}
                      disabled={isGradingLocked}
                      onValueChange={(val) => {
                        if (!isGradingLocked) setLabLanguage((val as string) || "python");
                      }}
                    >
                      <Select.Trigger className="w-full text-xs font-medium">
                        <Select.Value>
                          {labLanguage === "python"
                            ? "Python 3.12"
                            : labLanguage === "javascript"
                              ? "JavaScript (Node.js)"
                              : labLanguage === "typescript"
                                ? "TypeScript"
                                : labLanguage === "cpp"
                                  ? "C++ (GCC)"
                                  : labLanguage}
                        </Select.Value>
                      </Select.Trigger>
                      <Select.Content>
                        <Select.Item value="python">Python 3.12</Select.Item>
                        <Select.Item value="javascript">JavaScript (Node.js)</Select.Item>
                        <Select.Item value="typescript">TypeScript</Select.Item>
                        <Select.Item value="cpp">C++ (GCC)</Select.Item>
                      </Select.Content>
                    </Select>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="labStarterCode"
                      className="text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5"
                    >
                      <FileCode className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                      <span>Mã nguồn khởi đầu (Starter Code)</span>
                    </label>
                    <Textarea
                      id="labStarterCode"
                      rows={5}
                      value={labStarterCode}
                      onChange={(e) => setLabStarterCode(e.target.value)}
                      placeholder="# Khung hàm hoặc cấu trúc ban đầu cấp cho học viên…"
                      className="w-full font-mono text-xs"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="labTestCasesJson"
                        className="text-xs font-semibold text-foreground flex items-center gap-1.5"
                      >
                        <Terminal className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                        <span>Bộ Test Cases (JSON)</span>
                      </label>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        Tối thiểu 3 test cases
                      </span>
                    </div>

                    {labError && (
                      <div className="mb-2 p-2.5 rounded-lg bg-destructive/8 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
                        <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                        <span>{labError}</span>
                      </div>
                    )}

                    <Textarea
                      id="labTestCasesJson"
                      rows={8}
                      disabled={isGradingLocked}
                      value={labTestCasesJson}
                      onChange={(e) => {
                        setLabTestCasesJson(e.target.value);
                        setLabError("");
                      }}
                      className="w-full font-mono text-xs disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Quiz Matrix Configuration */}
            {(itemType === ItemType.PRACTICE_QUIZ || itemType === ItemType.GRADED_QUIZ) && (
              <fieldset
                disabled={isGradingLocked}
                className={cn(
                  "space-y-4 p-4 rounded-xl bg-surface-container-low/50 border border-border/70 m-0",
                  isGradingLocked && "opacity-60 pointer-events-none select-none",
                )}
              >
                <div className="flex items-center gap-2">
                  <HelpCircle className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <h4 className="text-xs font-bold text-foreground">Ma trận đề thi ngẫu nhiên</h4>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Bộ câu hỏi nguồn *
                  </label>
                  <Select
                    value={quizBankId}
                    onValueChange={(val) => {
                      setQuizBankId((val as string) || "");
                    }}
                  >
                    <Select.Trigger className="w-full text-xs font-medium">
                      <Select.Value placeholder="-- Chọn bộ câu hỏi --">
                        {(() => {
                          const bank = questionBanks.find((b) => b.id === quizBankId);
                          return bank
                            ? `${bank.title} (${bank.questions?.length || 0} câu hỏi)`
                            : "-- Chọn bộ câu hỏi --";
                        })()}
                      </Select.Value>
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="">-- Chọn bộ câu hỏi --</Select.Item>
                      {questionBanks.map((bank) => (
                        <Select.Item key={bank.id} value={bank.id}>
                          {bank.title} ({bank.questions?.length || 0} câu hỏi)
                        </Select.Item>
                      ))}
                    </Select.Content>
                  </Select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="quizTimeLimit"
                      className="block text-xs font-semibold text-foreground mb-1.5"
                    >
                      Thời gian làm bài (Phút)
                    </label>
                    <Input
                      id="quizTimeLimit"
                      type="number"
                      min={1}
                      max={180}
                      value={quizTimeLimit}
                      onChange={(e) => setQuizTimeLimit(e.target.value)}
                      className="w-full text-xs font-medium tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="quizPassingThreshold"
                      className="block text-xs font-semibold text-foreground mb-1.5"
                    >
                      Ngưỡng điểm đạt (%)
                    </label>
                    <Input
                      id="quizPassingThreshold"
                      type="number"
                      min={1}
                      max={100}
                      value={quizPassingThreshold}
                      onChange={(e) => setQuizPassingThreshold(e.target.value)}
                      className="w-full text-xs font-medium tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="quizEasyCount"
                      className="text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5"
                    >
                      <span
                        className="size-1.5 rounded-full bg-success shrink-0"
                        aria-hidden="true"
                      />
                      <span>Số câu Dễ</span>
                    </label>
                    <Input
                      id="quizEasyCount"
                      type="number"
                      min={0}
                      value={quizEasyCount}
                      onChange={(e) => setQuizEasyCount(e.target.value)}
                      className="w-full text-xs font-medium tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="quizMediumCount"
                      className="text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5"
                    >
                      <span
                        className="size-1.5 rounded-full bg-warning shrink-0"
                        aria-hidden="true"
                      />
                      <span>Số câu Vừa</span>
                    </label>
                    <Input
                      id="quizMediumCount"
                      type="number"
                      min={0}
                      value={quizMediumCount}
                      onChange={(e) => setQuizMediumCount(e.target.value)}
                      className="w-full text-xs font-medium tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="quizHardCount"
                      className="text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5"
                    >
                      <span
                        className="size-1.5 rounded-full bg-destructive shrink-0"
                        aria-hidden="true"
                      />
                      <span>Số câu Khó</span>
                    </label>
                    <Input
                      id="quizHardCount"
                      type="number"
                      min={0}
                      value={quizHardCount}
                      onChange={(e) => setQuizHardCount(e.target.value)}
                      className="w-full text-xs font-medium tabular-nums"
                    />
                  </div>
                </div>

                {itemType === ItemType.GRADED_QUIZ && (
                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <label
                        htmlFor="quizMaxAttempts"
                        className="block text-xs font-semibold text-foreground mb-1.5"
                      >
                        Số lần thử tối đa
                      </label>
                      <Input
                        id="quizMaxAttempts"
                        type="number"
                        min={1}
                        value={quizMaxAttempts}
                        onChange={(e) => setQuizMaxAttempts(e.target.value)}
                        className="w-full text-xs font-medium tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="quizCooldownHours"
                        className="block text-xs font-semibold text-foreground mb-1.5"
                      >
                        Thời gian chờ làm lại (Giờ)
                      </label>
                      <Input
                        id="quizCooldownHours"
                        type="number"
                        min={0}
                        value={quizCooldownHours}
                        onChange={(e) => setQuizCooldownHours(e.target.value)}
                        className="w-full text-xs font-medium tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </fieldset>
            )}

            {/* Essay / Peer review specific fields */}
            {itemType === ItemType.PEER_REVIEW && (
              <fieldset
                disabled={isGradingLocked}
                className={cn(
                  "space-y-4 pt-1 border-0 p-0 m-0",
                  isGradingLocked && "opacity-60 pointer-events-none select-none",
                )}
              >
                {peerError && (
                  <div className="p-3 rounded-xl bg-destructive/8 border border-destructive/20 text-destructive text-xs font-medium flex items-center gap-2">
                    <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                    <span>{peerError}</span>
                  </div>
                )}

                {/* ─── 0. Chế độ chấm điểm Bài tập tự luận ─── */}
                <div className="bg-surface-container-low/50 p-4 rounded-xl border border-border/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Award className="size-4 text-primary shrink-0" aria-hidden="true" />
                      <span>Hình thức Chấm điểm Bài tập tự luận</span>
                    </span>
                  </div>

                  <RadioGroup
                    value={String(essayGradingMode)}
                    onValueChange={(val) => setEssayGradingMode(Number(val) as EssayGradingMode)}
                    className="grid grid-cols-1 md:grid-cols-2 gap-3"
                  >
                    <div
                      className={cn(
                        "p-3 rounded-lg border transition-colors",
                        essayGradingMode === EssayGradingMode.PEER_REVIEW
                          ? "border-primary/50 bg-primary/5"
                          : "border-border/70 bg-card",
                      )}
                    >
                      <RadioItem
                        value={String(EssayGradingMode.PEER_REVIEW)}
                        label="Chấm chéo bạn học"
                        description="Học viên chấm chéo ẩn danh theo Rubric; tự chuyển Giảng viên nếu quá thời gian chờ."
                      />
                    </div>
                    <div
                      className={cn(
                        "p-3 rounded-lg border transition-colors",
                        essayGradingMode === EssayGradingMode.INSTRUCTOR_ONLY
                          ? "border-primary/50 bg-primary/5"
                          : "border-border/70 bg-card",
                      )}
                    >
                      <RadioItem
                        value={String(EssayGradingMode.INSTRUCTOR_ONLY)}
                        label="Chỉ Giảng viên / Trợ giảng chấm trực tiếp"
                        description="Không áp dụng chấm chéo; bài nộp chuyển thẳng vào hàng chờ Giảng viên."
                      />
                    </div>
                  </RadioGroup>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1 items-start">
                    <div className="flex flex-col justify-start">
                      <label
                        htmlFor="essayResubmissions"
                        className="text-xs font-bold text-foreground mb-1 min-h-9 flex items-end"
                      >
                        Số lượt nộp lại
                      </label>
                      <Input
                        id="essayResubmissions"
                        type="number"
                        min={0}
                        max={50}
                        required
                        value={essayResubmissions}
                        onChange={(e) => {
                          setEssayResubmissions(e.target.value);
                          if (peerError) setPeerError("");
                        }}
                        placeholder="2"
                        className="w-full text-xs font-semibold h-10"
                      />
                      <p className="text-xs text-muted-foreground mt-1.5 min-h-10 leading-relaxed">
                        {String(essayResubmissions).trim() === "0"
                          ? "0 lượt: Không cho nộp lại (học viên chỉ nộp 1 lần duy nhất)."
                          : String(essayResubmissions).trim() === ""
                            ? "Không được để trống (nhập 0 nếu không cho nộp lại)."
                            : `Cho phép nộp lại ${essayResubmissions} lần (tổng tối đa ${Number(essayResubmissions) + 1} lần nộp bài).`}
                      </p>
                    </div>

                    {essayGradingMode === EssayGradingMode.PEER_REVIEW && (
                      <>
                        <div className="flex flex-col justify-start">
                          <label className="text-xs font-bold text-foreground mb-1 min-h-9 flex items-end">
                            Số bài bạn học cần chấm
                          </label>
                          <Select
                            value={String(requiredPeerReviews)}
                            onValueChange={(val) => setRequiredPeerReviews(Number(val) || 3)}
                          >
                            <Select.Trigger className="w-full text-xs font-semibold h-10">
                              <Select.Value>
                                {`${requiredPeerReviews} bài bạn học${requiredPeerReviews === 3 ? " (Mặc định)" : ""}`}
                              </Select.Value>
                            </Select.Trigger>
                            <Select.Content>
                              {[1, 2, 3, 4, 5].map((cnt) => (
                                <Select.Item key={cnt} value={String(cnt)}>
                                  {cnt} bài bạn học {cnt === 3 ? "(Mặc định)" : ""}
                                </Select.Item>
                              ))}
                            </Select.Content>
                          </Select>
                          <p className="text-xs text-muted-foreground mt-1.5 min-h-10 leading-relaxed">
                            Học viên phải chấm đủ số bài này để hoàn thành học phần.
                          </p>
                        </div>
                        <div className="flex flex-col justify-start">
                          <label className="text-xs font-bold text-foreground mb-1 min-h-9 flex items-end">
                            Thời gian chờ chuyển Giảng viên chấm
                          </label>
                          <Select
                            value={String(coldStartHours)}
                            onValueChange={(val) => setColdStartHours(Number(val) || 48)}
                          >
                            <Select.Trigger className="w-full text-xs font-semibold h-10">
                              <Select.Value>
                                {coldStartHours === 24
                                  ? "24 giờ (1 ngày)"
                                  : coldStartHours === 72
                                    ? "72 giờ (3 ngày)"
                                    : `${coldStartHours} giờ (2 ngày - Mặc định)`}
                              </Select.Value>
                            </Select.Trigger>
                            <Select.Content>
                              <Select.Item value="24">24 giờ (1 ngày)</Select.Item>
                              <Select.Item value="48">48 giờ (2 ngày - Mặc định)</Select.Item>
                              <Select.Item value="72">72 giờ (3 ngày)</Select.Item>
                            </Select.Content>
                          </Select>
                          <p className="text-xs text-muted-foreground mt-1.5 min-h-10 leading-relaxed">
                            Sau số giờ này nếu lớp ít bài, tự động giảm chỉ tiêu chấm.
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* ─── 1. Đề bài bài tập & Hướng dẫn nộp bài (Markdown Preview) ─── */}
                <div className="bg-surface-container-low/50 p-4 rounded-xl border border-border/70">
                  <MarkdownDocumentEditor
                    id="peerReadingMarkdown"
                    courseId={courseId}
                    value={readingMarkdown}
                    onChange={setReadingMarkdown}
                    label="Yêu cầu Đề bài & Hướng dẫn nộp bài (Markdown)"
                    placeholder="## Yêu cầu Dự án / Bài tập&#10;Mô tả bối cảnh và mục tiêu cần giải quyết...&#10;&#10;## Hình thức nộp bài&#10;- Link sản phẩm: Figma, Canva, Github, Google Drive hoặc Slide...&#10;- Bản tóm tắt giải pháp / Bài luận văn bản."
                    emptyPreviewText="Xem trước đề bài sẽ hiển thị tại đây khi bạn nhập Markdown hoặc tải tệp lên…"
                  />
                </div>

                {/* ─── 2. Tiêu chí chấm điểm Peer Review (Visual Rubric Builder) ─── */}
                <div className="bg-surface-container-low/50 p-4 rounded-xl border border-border/70 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <Users className="size-4 text-primary shrink-0" aria-hidden="true" />
                      <h4 className="text-xs font-bold text-foreground">
                        Thang Tiêu chí Đánh giá (Rubric)
                      </h4>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        • Tổng {totalRubricScore} điểm
                      </span>
                    </div>

                    <Button
                      type="button"
                      variant="outlined"
                      size="xs"
                      onClick={handleAddRubricCriterion}
                      className="gap-1.5 shrink-0"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>Thêm tiêu chí</span>
                    </Button>
                  </div>

                  {/* Visual Rubric Builder */}
                  <div className="space-y-2.5">
                    {rubricItems.map((criterion, idx) => (
                      <div
                        key={criterion.criteriaId || idx}
                        className="p-3.5 rounded-lg bg-card border border-border/70 space-y-2.5 transition"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <span className="size-6 rounded-full bg-muted text-muted-foreground font-semibold text-xs tabular-nums flex items-center justify-center shrink-0">
                              {idx + 1}
                            </span>
                            <div className="flex-1 min-w-0">
                              <Input
                                required
                                value={criterion.title}
                                onChange={(e) => {
                                  handleUpdateRubricCriterion(idx, "title", e.target.value);
                                  if (peerError) setPeerError("");
                                }}
                                placeholder="Tên tiêu chí (bắt buộc, ví dụ: Tính chính xác, Trình bày...)"
                                className="w-full text-xs font-semibold"
                                aria-label={`Tên tiêu chí #${idx + 1}`}
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                            <div className="flex items-center gap-1">
                              <span className="text-xs text-muted-foreground font-medium">
                                Tối đa:
                              </span>
                              <Input
                                type="number"
                                min={1}
                                max={100}
                                value={criterion.maxScore}
                                onChange={(e) =>
                                  handleUpdateRubricCriterion(
                                    idx,
                                    "maxScore",
                                    Number(e.target.value) || 0,
                                  )
                                }
                                className="w-20 text-xs font-bold text-center"
                                aria-label={`Điểm tối đa tiêu chí #${idx + 1}`}
                              />
                              <span className="text-xs text-muted-foreground font-semibold">
                                điểm
                              </span>
                            </div>

                            <Button
                              type="button"
                              variant="text"
                              size="xs"
                              disabled={rubricItems.length <= 1}
                              onClick={() => handleRemoveRubricCriterion(idx)}
                              className="text-destructive hover:bg-destructive/10 p-1.5 h-auto rounded-lg disabled:opacity-30 disabled:cursor-not-allowed"
                              aria-label={`Xóa tiêu chí #${idx + 1}`}
                              title={
                                rubricItems.length <= 1
                                  ? "Bắt buộc phải có ít nhất 1 tiêu chí đánh giá"
                                  : "Xóa tiêu chí này"
                              }
                            >
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        </div>

                        <Textarea
                          value={criterion.description}
                          onChange={(e) =>
                            handleUpdateRubricCriterion(idx, "description", e.target.value)
                          }
                          rows={2}
                          placeholder="Mô tả chỉ dẫn cách chấm: Tiêu chuẩn để đạt điểm tối đa ở tiêu chí này..."
                          className="w-full text-xs"
                          aria-label={`Mô tả tiêu chí #${idx + 1}`}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </fieldset>
            )}
          </div>

          {/* Fixed Footer Buttons */}
          <Dialog.Footer className="pt-3 mt-2 border-t border-border/60 shrink-0">
            <Button type="button" variant="text" size="sm" onClick={onClose}>
              {"Hủy"}
            </Button>
            <Button
              type="submit"
              variant="filled"
              size="sm"
              disabled={saving}
              className="text-xs font-bold shadow-md"
            >
              {isGradingLocked
                ? "Gửi duyệt cập nhật"
                : isEdit
                  ? "Cập nhật Học liệu"
                  : "Xác nhận tạo Học liệu"}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
}
