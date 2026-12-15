"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Clock,
  RefreshCw,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  FileText,
  UserCheck,
  ShieldCheck,
  RotateCcw,
  Lock,
  BookOpen,
  MessageSquare,
  X,
  Eye,
  PenLine,
} from "lucide-react";
import { renderMarkdown } from "@/components/ai/AIChatMarkdownRenderer";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { ErrorState } from "@/components/ui/ErrorState";
import { NumberField } from "@/components/ui/NumberField";
import { Progress } from "@/components/ui/Progress";
import { Textarea } from "@/components/ui/Textarea";
import { Slider } from "@/components/ui/Slider";
import { useToast } from "@/components/ui/Toast";
import { cn, getSafeExternalUrl } from "@/lib/utils";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useGradingSubmissionDetailQuery,
  useClaimGradingTaskMutation,
  useRenewGradingTaskLockMutation,
  useReleaseGradingTaskMutation,
  useSubmitStaffGradingMutation,
} from "@/lib/query_hooks";
import { create } from "@bufbuild/protobuf";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { patchStudioGradingActiveSubmission } from "@/lib/studio_ai_context_store";
import {
  GradingProvenance,
  GradingQueueStatus,
  RubricCriteriaSchema,
  type RubricCriteria,
} from "@/gen/assessment/v1/assessment_pb";

interface EvaluationModalProps {
  isOpen: boolean;
  submissionId: string;
  initialMode?: "view" | "grade";
  onClose: () => void;
  onGradedSuccessfully?: () => void;
  onTaskClaimed?: () => void;
  onTaskReleased?: () => void;
}

export function EvaluationModal({
  isOpen,
  submissionId,
  initialMode = "grade",
  onClose,
  onGradedSuccessfully,
  onTaskClaimed,
  onTaskReleased,
}: EvaluationModalProps) {
  const { toast } = useToast();
  const { userId: currentUserId } = useAuth();
  const [mode, setMode] = useState<"view" | "grade">(initialMode);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
    }
  }, [isOpen, initialMode]);

  const {
    data: detail,
    isLoading,
    isError,
  } = useGradingSubmissionDetailQuery(submissionId, {
    enabled: isOpen && !!submissionId,
  });

  const claimTaskMutation = useClaimGradingTaskMutation();
  const renewLockMutation = useRenewGradingTaskLockMutation();
  const releaseLockMutation = useReleaseGradingTaskMutation();
  const submitGradingMutation = useSubmitStaffGradingMutation();

  // Local form state
  const [criteriaScores, setCriteriaScores] = useState<Record<string, number>>({});
  const [feedback, setFeedback] = useState("");

  // Countdown timer state & active lock expiry tracking
  const [activeLockExpiresAt, setActiveLockExpiresAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState<number | null>(null);
  const hasExpiredRef = useRef(false);
  const lastInitializedKeyRef = useRef<string>("");
  const onCloseRef = useRef(onClose);
  const toastRef = useRef(toast);
  const releaseLockMutateRef = useRef(releaseLockMutation.mutate);

  useEffect(() => {
    onCloseRef.current = onClose;
    toastRef.current = toast;
    releaseLockMutateRef.current = releaseLockMutation.mutate;
  });

  useEffect(() => {
    setCurrentTimeMs(Date.now());
  }, []);

  // Sync activeLockExpiresAt when detail loads (clear stale lock when empty)
  useEffect(() => {
    const nextLock = detail?.submission?.lockExpiresAt || null;
    setActiveLockExpiresAt((prev) => (prev === nextLock ? prev : nextLock));
    if (nextLock) {
      hasExpiredRef.current = false;
    }
  }, [detail?.submission?.lockExpiresAt]);

  const isLockActive = useMemo(() => {
    if (!activeLockExpiresAt) return false;
    if (remainingSeconds !== null) return remainingSeconds > 0;
    if (!currentTimeMs) return false;
    const expiresAt = new Date(activeLockExpiresAt).getTime();
    return expiresAt > currentTimeMs;
  }, [activeLockExpiresAt, remainingSeconds, currentTimeMs]);

  const isLockedByOther = Boolean(
    detail?.submission?.lockedByUserId &&
    detail.submission.lockedByUserId !== currentUserId &&
    isLockActive,
  );

  const isInstructorOnly = detail?.submission?.essayGradingMode === "INSTRUCTOR_ONLY";
  const reqPeers =
    (detail?.submission?.requiredPeerReviews ?? 0) > 0
      ? detail!.submission!.requiredPeerReviews
      : 3;
  const coldHours =
    (detail?.submission?.coldStartHours ?? 0) > 0 ? detail!.submission!.coldStartHours : 48;

  const isOverdue = Boolean(
    !isInstructorOnly &&
    currentTimeMs &&
    !isLockedByOther &&
    !detail?.submission?.lockedByUserId &&
    !detail?.submission?.isAppeal &&
    !detail?.submission?.isOutlier &&
    detail?.submission?.status !== GradingQueueStatus.GRADED &&
    detail?.submission?.submittedAt &&
    currentTimeMs - new Date(detail.submission.submittedAt).getTime() > coldHours * 3600 * 1000 &&
    !detail?.submission?.staffScore &&
    (detail?.peerReviews?.length ?? 0) < reqPeers,
  );

  const staffGradingsList = useMemo(() => {
    if (!detail) return [];
    const list =
      detail.staffGradings && detail.staffGradings.length > 0
        ? [...detail.staffGradings]
        : detail.currentStaffGrading
          ? [detail.currentStaffGrading]
          : [];
    return list.sort((a, b) => new Date(b.gradedAt).getTime() - new Date(a.gradedAt).getTime());
  }, [detail]);

  // Sync initial rubric criteria scores and existing staff grading when detail loads
  useEffect(() => {
    if (!isOpen) {
      lastInitializedKeyRef.current = "";
      return;
    }
    if (!detail) return;

    const currentKey = `${detail.submission?.submissionId || submissionId}_${mode}`;
    if (lastInitializedKeyRef.current === currentKey) {
      return;
    }
    lastInitializedKeyRef.current = currentKey;

    const initialScores: Record<string, number> = {};
    const existingGrading = detail.currentStaffGrading;

    if (existingGrading && existingGrading.gradedCriteria.length > 0) {
      existingGrading.gradedCriteria.forEach((c) => {
        initialScores[c.criteriaId] = c.scoreGiven;
      });
      setFeedback(existingGrading.feedback || "");
    } else {
      // Default to 0 points for all criteria and empty feedback
      if (detail.rubricCriteria.length > 0) {
        detail.rubricCriteria.forEach((c) => {
          initialScores[c.criteriaId] = 0;
        });
      }
      setFeedback("");
    }
    setCriteriaScores(initialScores);
  }, [detail, mode, isOpen, submissionId]);

  // Publish active open submission & Rubric to Studio AI context (student text sanitized & wrapped)
  useEffect(() => {
    if (!isOpen || !detail) {
      patchStudioGradingActiveSubmission(null);
      return;
    }
    const rawText = (detail.textContent || "").trim();
    const safeExcerpt = rawText
      .slice(0, 2000)
      .replace(/<\/?untrusted_student_submission[^>]*>/gi, "");
    patchStudioGradingActiveSubmission({
      submissionId: detail.submission?.submissionId || submissionId,
      assignmentTitle: detail.submission?.itemTitle || "Bài tập tự luận",
      assignmentPrompt: (detail.assignmentPrompt || "").slice(0, 1200),
      studentSubmissionExcerpt: safeExcerpt
        ? `<untrusted_student_submission>\n${safeExcerpt}\n</untrusted_student_submission>`
        : "(Không có nội dung văn bản)",
      mode,
      rubricCriteria: detail.rubricCriteria.map((c) => ({
        criteriaId: c.criteriaId,
        title: c.title,
        description: c.description || "",
        maxScore: c.maxScore,
      })),
    });
    return () => {
      patchStudioGradingActiveSubmission(null);
    };
  }, [detail, isOpen, mode, submissionId]);

  usePageAction({
    id: "draft-rubric-evaluation",
    label:
      "Điền nháp điểm từng tiêu chí Rubric và nhận xét vào biểu mẫu chấm bài (giảng viên tự rà soát và chốt điểm)",
    policy: "confirm",
    paramsHint: detail?.rubricCriteria?.length
      ? `fields: [${detail.rubricCriteria
          .map(
            (c) => `{ key: 'score_${c.criteriaId}', label: '${c.title} (tối đa ${c.maxScore})' }`,
          )
          .join(", ")}, { key: 'feedback', label: 'Nhận xét chi tiết cho học viên' }]`
      : "fields: [{ key: 'feedback', label: 'Nhận xét chi tiết' }]",
    enabled: Boolean(
      isOpen && detail && mode === "grade" && !isLockedByOther && detail.rubricCriteria.length > 0,
    ),
    run: (value) => {
      if (!detail || detail.rubricCriteria.length === 0) {
        throw new Error("Không tìm thấy biểu mẫu Rubric đang mở.");
      }
      const parsed = parsePageActionPayload(value);
      const nextScores: Record<string, number> = { ...criteriaScores };
      let updatedCount = 0;

      for (const criterion of detail.rubricCriteria) {
        const rawScore =
          parsed.fields[`score_${criterion.criteriaId}`] ??
          parsed.fields[criterion.criteriaId] ??
          parsed.fields[criterion.title];
        if (rawScore !== undefined && rawScore.trim() !== "") {
          const num = Number(rawScore);
          if (!Number.isNaN(num)) {
            const clamped = Math.max(0, Math.min(criterion.maxScore, Math.round(num * 10) / 10));
            nextScores[criterion.criteriaId] = clamped;
            updatedCount += 1;
          }
        }
      }

      const nextFeedback = (parsed.fields.feedback ?? parsed.raw).trim();
      if (updatedCount === 0 && !nextFeedback) {
        throw new Error("Chưa có điểm tiêu chí hoặc nhận xét hợp lệ để điền vào biểu mẫu.");
      }

      setCriteriaScores(nextScores);
      if (nextFeedback) {
        setFeedback(nextFeedback);
      }
      toast({
        title: "Đã điền nháp điểm Rubric & nhận xét",
        description: "Hãy rà soát lại điểm và bấm Chốt điểm trên biểu mẫu khi đã ưng ý.",
        type: "success",
      });
      return `Đã điền nháp ${updatedCount}/${detail.rubricCriteria.length} tiêu chí Rubric và nhận xét vào biểu mẫu (chưa chốt điểm).`;
    },
  });

  // Handle lock expiration countdown and auto-release on timeout
  useEffect(() => {
    if (!activeLockExpiresAt) {
      setRemainingSeconds((prev) => (prev === null ? prev : null));
      return;
    }

    const calculateRemaining = () => {
      const expiresAt = new Date(activeLockExpiresAt).getTime();
      const now = Date.now();
      return Math.max(0, Math.floor((expiresAt - now) / 1000));
    };

    const initialDiff = calculateRemaining();
    setRemainingSeconds((prev) => (prev === initialDiff ? prev : initialDiff));

    // If already expired on initial check (only auto-release in active grading mode)
    if (initialDiff <= 0) {
      if (
        mode === "grade" &&
        !isLockedByOther &&
        !hasExpiredRef.current &&
        detail?.submission?.lockedByUserId
      ) {
        hasExpiredRef.current = true;
        releaseLockMutateRef.current(
          { submissionId },
          {
            onSettled: () => {
              toastRef.current({
                title: "Hết thời gian giữ bài",
                description:
                  "Thời gian giữ bài chấm (30 phút) đã kết thúc. Bài nộp đã được tự động nhả về hàng chờ.",
                type: "warning",
              });
              onCloseRef.current();
            },
          },
        );
      }
      return;
    }

    const interval = setInterval(() => {
      const diff = calculateRemaining();
      setRemainingSeconds((prev) => (prev === diff ? prev : diff));
      if (diff <= 0) {
        clearInterval(interval);
        if (
          mode === "grade" &&
          !isLockedByOther &&
          !hasExpiredRef.current &&
          detail?.submission?.lockedByUserId
        ) {
          hasExpiredRef.current = true;
          releaseLockMutateRef.current(
            { submissionId },
            {
              onSettled: () => {
                toastRef.current({
                  title: "Hết thời gian giữ bài",
                  description:
                    "Thời gian giữ bài chấm (30 phút) đã kết thúc. Bài nộp đã được tự động nhả về hàng chờ.",
                  type: "warning",
                });
                onCloseRef.current();
              },
            },
          );
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [
    activeLockExpiresAt,
    isLockedByOther,
    mode,
    submissionId,
    detail?.submission?.lockedByUserId,
  ]);

  // Calculate total score and max total score
  const { currentTotalScore, maxPossibleScore } = useMemo(() => {
    if (!detail?.rubricCriteria) return { currentTotalScore: 0, maxPossibleScore: 100 };
    let current = 0;
    let max = 0;
    detail.rubricCriteria.forEach((c) => {
      current += criteriaScores[c.criteriaId] ?? 0;
      max += c.maxScore;
    });
    return {
      currentTotalScore: Number(current.toFixed(1)),
      maxPossibleScore: max || 100,
    };
  }, [detail?.rubricCriteria, criteriaScores]);

  // Format seconds into MM:SS
  const formatTime = (secs: number) => {
    const minutes = Math.floor(secs / 60);
    const seconds = secs % 60;
    return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  // Handle renew lock (+15 minutes)
  const handleRenewLock = async () => {
    try {
      const res = await renewLockMutation.mutateAsync({
        submissionId,
        extendMinutes: 15,
      });
      if (res.lockExpiresAt) {
        setActiveLockExpiresAt(res.lockExpiresAt);
      }
      if (res.remainingSeconds) {
        setRemainingSeconds(res.remainingSeconds);
      }
      hasExpiredRef.current = false;
      toast({
        title: "Đã đặt lại thời gian giữ bài",
        description: "Thời gian chấm bài đã được đặt lại 15 phút.",
        type: "success",
      });
    } catch (err) {
      toast({
        title: "Gia hạn thất bại",
        description: mapConnectError(
          err,
          "Không thể gia hạn khóa chấm. Vui lòng kiểm tra lại quyền hạn.",
        ),
        type: "error",
      });
    }
  };

  // Handle release task (Explicit "Hủy giữ bài" button)
  const handleReleaseTask = async () => {
    try {
      await releaseLockMutation.mutateAsync({ submissionId });
      toast({
        title: "Đã hủy giữ bài",
        description: "Bài nộp đã được trả về hàng chờ chấm chung.",
        type: "default",
      });
      onTaskReleased?.();
      onClose();
    } catch (err) {
      toast({
        title: "Lỗi hủy giữ bài",
        description: mapConnectError(err, "Không thể hủy giữ bài vào lúc này."),
        type: "error",
      });
    }
  };

  // Switch to grading mode from view mode
  const handleSwitchToGrading = async () => {
    try {
      if (
        !isLockedByOther &&
        (!detail?.submission?.lockedByUserId || detail.submission.lockedByUserId !== currentUserId)
      ) {
        const res = await claimTaskMutation.mutateAsync({ submissionId });
        if (res.lockExpiresAt) {
          setActiveLockExpiresAt(res.lockExpiresAt);
          hasExpiredRef.current = false;
        }
      }
      setMode("grade");
      onTaskClaimed?.();
      toast({
        title: "Đã tiếp nhận bài nộp",
        description: "Bạn đang giữ bài làm này trong 30 phút để chấm điểm.",
        type: "success",
      });
    } catch (err) {
      toast({
        title: "Không thể tiếp nhận bài nộp",
        description: mapConnectError(
          err,
          "Bài nộp này có thể đang được nhân sự khác xử lý. Vui lòng thử lại sau.",
        ),
        type: "error",
      });
    }
  };

  // Close modal without releasing lock (keep lock so teacher can resume)
  const handleClose = () => {
    onClose();
  };

  // Handle submit grading (Immediate Publishing model)
  const handleSubmitGrading = async () => {
    if (!detail) return;

    const payloadCriteria: RubricCriteria[] = detail.rubricCriteria.map((c) =>
      create(RubricCriteriaSchema, {
        criteriaId: c.criteriaId,
        title: c.title,
        maxScore: c.maxScore,
        scoreGiven: criteriaScores[c.criteriaId] ?? 0,
        feedback: "",
        description: c.description || "",
      }),
    );

    const normalizedTotalScore =
      maxPossibleScore > 0
        ? Number(((currentTotalScore / maxPossibleScore) * 100.0).toFixed(2))
        : 0;

    try {
      await submitGradingMutation.mutateAsync({
        submissionId,
        gradedCriteria: payloadCriteria,
        totalScore: normalizedTotalScore,
        feedback: feedback.trim(),
        resolveAppeal: Boolean(detail.submission?.isAppeal),
        appealResolutionNotes: feedback.trim(),
        provenance: GradingProvenance.INSTRUCTOR,
      });

      toast({
        title: "Đã hoàn tất chấm điểm!",
        description:
          "Điểm đã được công bố ngay lập tức cho học viên và cập nhật vào hồ sơ học tập.",
        type: "success",
      });

      if (onGradedSuccessfully) {
        onGradedSuccessfully();
      }
      onClose();
    } catch (err) {
      toast({
        title: "Chấm điểm thất bại",
        description: mapConnectError(
          err,
          "Đã có lỗi xảy ra khi lưu kết quả chấm bài. Vui lòng thử lại.",
        ),
        type: "error",
      });
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <Dialog.Content
        size="full"
        className="max-w-6xl w-[calc(100%-1.5rem)] sm:w-[95vw] h-[92dvh] max-h-[92dvh] p-0 flex flex-col rounded-2xl overflow-hidden bg-background border border-border/80"
      >
        {/* Modal Top Header Bar */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-border/80 bg-card flex items-center justify-between gap-3 flex-wrap shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="size-9 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
              <BookOpen className="size-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs text-muted-foreground truncate">
                Khóa học:{" "}
                <span className="font-semibold text-foreground">
                  {detail?.submission?.courseTitle || "Khóa học"}
                </span>
              </p>
              <h2 className="text-base font-bold text-foreground leading-snug truncate">
                {detail?.submission?.itemTitle || "Chi tiết bài nộp"}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* View Mode indicator OR Soft Lock Countdown Timer & Renew Action */}
            {mode === "view" ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-muted text-muted-foreground border border-border">
                <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Chế độ xem</span>
              </div>
            ) : isLockActive ? (
              <div
                className={cn(
                  "flex items-center gap-2 px-3 py-1 rounded-lg text-xs font-medium border",
                  isLockedByOther
                    ? "bg-surface-container-low text-warning-text border-border border-s-2 border-s-warning"
                    : remainingSeconds !== null && remainingSeconds <= 120
                      ? "bg-error-container text-on-error-container border-destructive/40 border-s-2 border-s-destructive"
                      : remainingSeconds !== null && remainingSeconds <= 300
                        ? "bg-surface-container-low text-warning-text border-border border-s-2 border-s-warning"
                        : "bg-muted/60 text-foreground border-border",
                )}
              >
                {isLockedByOther ? (
                  <Lock className="size-3.5 shrink-0 text-warning-text" aria-hidden="true" />
                ) : (
                  <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="tabular-nums">
                  {isLockedByOther
                    ? `${detail?.submission?.lockedByName ? `Đang giữ: ${detail.submission.lockedByName}` : "Đang được chấm"}${remainingSeconds !== null ? ` · ${formatTime(remainingSeconds)}` : ""}`
                    : remainingSeconds !== null && remainingSeconds > 0
                      ? `Giữ bài: ${formatTime(remainingSeconds)}`
                      : "Hết hạn giữ bài"}
                </span>

                {!isLockedByOther && remainingSeconds !== null && remainingSeconds > 0 && (
                  <Button
                    type="button"
                    variant="tonal"
                    size="xs"
                    onClick={handleRenewLock}
                    disabled={renewLockMutation.isPending}
                    title="Đặt lại 15 phút thời gian chấm bài"
                    className="shrink-0"
                  >
                    <RefreshCw
                      className={cn("size-3", renewLockMutation.isPending && "animate-spin")}
                      aria-hidden="true"
                    />
                    <span>Đặt lại 15p</span>
                  </Button>
                )}
              </div>
            ) : null}

            <IconButton
              type="button"
              variant="standard"
              size="sm"
              onClick={handleClose}
              aria-label="Đóng cửa sổ"
            >
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        {/* Modal Main Content - Dual-Pane Layout */}
        <div className="flex-1 flex flex-col md:flex-row overflow-y-auto overscroll-contain md:overflow-hidden min-h-0">
          {isLoading ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="flex flex-col items-center gap-3">
                <Progress.Circular size="md" ariaLabel="Đang tải dữ liệu bài làm" />
                <p aria-live="polite" className="text-sm font-medium text-muted-foreground">
                  Đang tải dữ liệu bài làm và thang điểm tiêu chí…
                </p>
              </div>
            </div>
          ) : isError || !detail ? (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md w-full">
                <ErrorState
                  title="Không thể tải thông tin bài làm"
                  description="Có thể bài làm đã bị xóa hoặc phiên làm việc đã hết hạn. Vui lòng thử lại."
                  action={
                    <Button type="button" variant="outlined" size="sm" onClick={onClose}>
                      Đóng cửa sổ
                    </Button>
                  }
                />
              </div>
            </div>
          ) : (
            <>
              {/* LEFT PANE: Student Submission Content (60%) */}
              <div className="md:flex-1 md:w-[60%] md:overflow-y-auto md:overscroll-contain p-5 sm:p-6 space-y-5 border-b md:border-b-0 md:border-e border-border/80 bg-background">
                {/* Student Info Card */}
                <div className="p-4 rounded-2xl bg-card border border-border/80 flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={detail.submission?.studentAvatarUrl || ""}
                      name={detail.submission?.studentName || "Học viên"}
                      size="md"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-foreground text-sm sm:text-base truncate">
                          {detail.submission?.studentName || "Học viên"}
                        </h3>
                        <Badge variant="secondary" size="sm">
                          Học viên
                        </Badge>
                        {detail.attemptNumber > 1 && (
                          <Badge variant="outlined" size="sm">
                            <span className="tabular-nums">Lần nộp thứ {detail.attemptNumber}</span>
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                        <Clock className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>Nộp lúc:</span>
                        {detail.submission?.submittedAt ? (
                          <time
                            dateTime={detail.submission.submittedAt}
                            className="tabular-nums font-medium text-foreground"
                          >
                            {new Date(detail.submission.submittedAt).toLocaleString("vi-VN", {
                              hour: "2-digit",
                              minute: "2-digit",
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                            })}
                          </time>
                        ) : (
                          <span>Không rõ</span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isLockedByOther ? (
                      <Badge variant="warning" size="sm">
                        <Lock className="size-3 text-warning-text" aria-hidden="true" />
                        <span>Đang giữ: {detail.submission?.lockedByName || "Đồng nghiệp"}</span>
                      </Badge>
                    ) : (
                      <>
                        {isInstructorOnly && (
                          <Badge variant="secondary" size="sm">
                            Chỉ giảng viên chấm
                          </Badge>
                        )}
                        {isOverdue && (
                          <Badge variant="destructive" size="sm">
                            <Clock className="size-3 text-destructive" aria-hidden="true" />
                            <span className="tabular-nums">
                              Quá hạn {coldHours}h ({detail.peerReviews?.length ?? 0}/{reqPeers} bạn
                              học)
                            </span>
                          </Badge>
                        )}
                        {detail.submission?.isAppeal && (
                          <Badge variant="tertiary" size="sm">
                            Khiếu nại điểm
                          </Badge>
                        )}
                        {detail.submission?.isOutlier && (
                          <Badge variant="warning" size="sm">
                            Điểm lệch chuẩn
                          </Badge>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Read-Only Callout (when locked by another staff member) */}
                {isLockedByOther && (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-warning space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-xs text-foreground">
                      <Lock className="size-4 shrink-0 text-warning-text" aria-hidden="true" />
                      <span>
                        Bài nộp đang được {detail.submission?.lockedByName || "đồng nghiệp"} tiếp
                        nhận chấm
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed pl-6">
                      Bạn đang ở chế độ chỉ đọc để tránh chấm trùng lặp. Các tiêu chí điểm và nhận
                      xét sẽ mở khóa sau khi người chấm hiện tại hoàn tất hoặc hết thời gian giữ
                      bài.
                    </p>
                  </div>
                )}

                {/* Overdue Alert Callout */}
                {isOverdue && (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-destructive space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-xs text-foreground">
                      <Clock className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                      <span>Bài nộp quá hạn {coldHours} giờ — cần can thiệp chấm bài</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed pl-6">
                      Bài nộp đã quá {coldHours} giờ nhưng chưa đủ đánh giá chéo từ học viên. Giảng
                      viên hoặc trợ giảng vui lòng trực tiếp chấm điểm ở bảng bên phải.
                    </p>
                  </div>
                )}

                {/* Appeal Reason Callout */}
                {detail.submission?.isAppeal && detail.submission?.appealReason && (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-tertiary space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-xs text-foreground">
                      <AlertTriangle className="size-4 shrink-0 text-tertiary" aria-hidden="true" />
                      <span>Lý do học viên khiếu nại phúc khảo</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed ps-6">
                      {detail.submission.appealReason}
                    </p>
                  </div>
                )}

                {/* Outlier Alert Callout */}
                {detail.submission?.isOutlier && (
                  <div className="p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-warning space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-xs text-foreground">
                      <AlertTriangle
                        className="size-4 shrink-0 text-warning-text"
                        aria-hidden="true"
                      />
                      <span>Phát hiện điểm đánh giá chéo lệch chuẩn</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed ps-6">
                      Độ chênh lệch điểm giữa các học viên vượt quá 30%. Vui lòng rà soát bài làm và
                      lịch sử chấm bên dưới để chốt điểm công bằng.
                    </p>
                  </div>
                )}

                {/* Assignment Prompt / Đề bài */}
                <section className="rounded-2xl border border-border/80 bg-card overflow-hidden">
                  <div className="px-5 py-3 border-b border-border/70 flex items-center gap-2">
                    <BookOpen className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-foreground">Đề bài</h3>
                  </div>
                  <div className="p-5 text-sm leading-relaxed text-foreground select-text">
                    {detail.assignmentPrompt ? (
                      <div className="space-y-3 leading-relaxed">
                        {renderMarkdown(detail.assignmentPrompt)}
                      </div>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        Không có nội dung mô tả đề bài cho bài tập này.
                      </p>
                    )}
                  </div>
                </section>

                {/* Submission Text Content */}
                <section className="rounded-2xl border border-border/80 bg-card overflow-hidden">
                  <div className="px-5 py-3 border-b border-border/70 flex items-center gap-2">
                    <FileText className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-foreground">
                      Nội dung bài làm của học viên
                    </h3>
                  </div>
                  <div className="p-5 text-sm leading-relaxed text-foreground whitespace-pre-wrap font-sans min-h-36 select-text">
                    {detail.textContent ? (
                      detail.textContent
                    ) : (
                      <span className="italic text-muted-foreground">
                        Học viên không nộp phần giải trình văn bản trực tiếp.
                      </span>
                    )}
                  </div>
                </section>

                {/* Attached File/URL */}
                {detail.submissionUrl && (
                  <div className="p-4 rounded-2xl bg-card border border-border/80 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="size-9 rounded-xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
                        <ExternalLink className="size-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">
                          Tệp đính kèm / liên kết bài làm
                        </p>
                        {getSafeExternalUrl(detail.submissionUrl) ? (
                          <a
                            href={getSafeExternalUrl(detail.submissionUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm font-semibold text-primary hover:underline truncate block"
                          >
                            {detail.submissionUrl}
                          </a>
                        ) : (
                          <span className="text-xs font-mono text-destructive">
                            Liên kết không hợp lệ ({detail.submissionUrl})
                          </span>
                        )}
                      </div>
                    </div>
                    {getSafeExternalUrl(detail.submissionUrl) && (
                      <Button
                        type="button"
                        variant="outlined"
                        size="xs"
                        className="shrink-0"
                        onClick={() => {
                          const safe = getSafeExternalUrl(detail.submissionUrl);
                          if (safe) window.open(safe, "_blank", "noopener,noreferrer");
                        }}
                      >
                        Mở liên kết
                      </Button>
                    )}
                  </div>
                )}

                {/* Staff Evaluations History Section */}
                <section className="rounded-2xl border border-border/80 bg-card overflow-hidden">
                  <div className="px-5 py-3 border-b border-border/70 flex items-center gap-2">
                    <ShieldCheck className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-semibold text-foreground">
                      Lịch sử chấm điểm của giảng viên
                    </h3>
                  </div>
                  <div className="p-5 space-y-3">
                    {staffGradingsList.length === 0 ? (
                      <div className="p-4 rounded-xl bg-muted/30 border border-dashed border-border text-center space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">
                          Chưa có giảng viên hoặc trợ giảng nào chấm bài nộp này.
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Bạn có thể tiếp nhận và chấm điểm trực tiếp ở bảng bên phải.
                        </p>
                      </div>
                    ) : (
                      staffGradingsList.map((staff, sIdx) => {
                        const isLatest = sIdx === 0;
                        const isInstructor =
                          staff.provenance === GradingProvenance.INSTRUCTOR ||
                          String(staff.provenance).includes("INSTRUCTOR") ||
                          Number(staff.provenance) === 4;
                        return (
                          <div
                            key={staff.staffId || sIdx}
                            className={cn(
                              "p-4 rounded-xl border space-y-3 text-xs",
                              isLatest
                                ? "bg-surface-container border-border border-s-2 border-s-primary"
                                : "bg-muted/25 border-border/70",
                            )}
                          >
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  src={staff.staffAvatarUrl}
                                  name={staff.staffName || "Giảng viên"}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-foreground text-sm truncate">
                                      {staff.staffName ||
                                        (isInstructor ? "Giảng viên phụ trách" : "Trợ giảng")}
                                    </span>
                                    <Badge
                                      variant={isInstructor ? "secondary" : "success"}
                                      size="sm"
                                    >
                                      {isInstructor ? "Giảng viên" : "Trợ giảng"}
                                    </Badge>
                                    {isLatest && (
                                      <Badge variant="primary" size="sm">
                                        Điểm hiện tại
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                                    <Clock className="size-3 shrink-0" aria-hidden="true" />
                                    {staff.gradedAt ? (
                                      <time dateTime={staff.gradedAt} className="tabular-nums">
                                        {new Date(staff.gradedAt).toLocaleString("vi-VN", {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                          day: "2-digit",
                                          month: "2-digit",
                                          year: "numeric",
                                        })}
                                      </time>
                                    ) : (
                                      <span>Chưa ghi nhận thời gian</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <span
                                className={cn(
                                  "font-bold tabular-nums px-2.5 py-1 rounded-lg border shrink-0",
                                  isLatest
                                    ? "text-sm text-success bg-card border-border"
                                    : "text-xs text-muted-foreground bg-muted border-border",
                                )}
                              >
                                {staff.score.toFixed(1)} / 100 điểm
                              </span>
                            </div>

                            {staff.feedback && (
                              <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap border-s-2 border-s-primary ps-3">
                                {staff.feedback}
                              </p>
                            )}

                            {staff.gradedCriteria && staff.gradedCriteria.length > 0 && (
                              <div className="pt-2 border-t border-border/60 space-y-1.5">
                                <p className="text-xs font-medium text-muted-foreground">
                                  Điểm theo tiêu chí
                                </p>
                                <div className="rounded-lg border border-border/70 bg-card divide-y divide-border/60">
                                  {staff.gradedCriteria.map((c) => (
                                    <div
                                      key={c.criteriaId}
                                      className="px-3 py-2 text-xs flex items-center justify-between gap-3"
                                    >
                                      <span className="font-medium text-foreground leading-snug break-words">
                                        {c.title}
                                      </span>
                                      <span className="font-semibold text-foreground font-mono tabular-nums shrink-0">
                                        {c.scoreGiven}
                                        <span className="text-muted-foreground font-normal">
                                          {" "}
                                          / {c.maxScore}
                                        </span>
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                {/* Peer Review History Section (only for PEER_REVIEW mode) */}
                {!isInstructorOnly && (
                  <section className="rounded-2xl border border-border/80 bg-card overflow-hidden">
                    <div className="px-5 py-3 border-b border-border/70 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <UserCheck className="size-4 text-primary shrink-0" aria-hidden="true" />
                        <h3 className="text-sm font-semibold text-foreground">
                          Lịch sử đánh giá chéo của học viên
                        </h3>
                      </div>
                      {detail.submission?.isOutlier && (
                        <Badge variant="warning" size="sm">
                          Độ lệch &gt; 30%
                        </Badge>
                      )}
                    </div>
                    <div className="p-5 space-y-3">
                      {!detail.peerReviews || detail.peerReviews.length === 0 ? (
                        <div className="p-4 rounded-xl bg-muted/30 border border-dashed border-border text-center">
                          <p className="text-xs font-medium text-muted-foreground">
                            Chưa có học viên nào đánh giá chéo bài nộp này.
                          </p>
                        </div>
                      ) : (
                        detail.peerReviews.map((peer, idx) => (
                          <div
                            key={peer.reviewId || idx}
                            className="p-4 rounded-xl bg-muted/25 border border-border/70 space-y-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  src={peer.reviewerAvatarUrl}
                                  name={peer.reviewerName || `Học viên #${idx + 1}`}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-foreground text-sm truncate">
                                      {peer.reviewerName || `Học viên #${idx + 1}`}
                                    </span>
                                    <Badge variant="secondary" size="sm">
                                      Học viên
                                    </Badge>
                                  </div>
                                  <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                                    <Clock className="size-3 shrink-0" aria-hidden="true" />
                                    {peer.reviewedAt ? (
                                      <time dateTime={peer.reviewedAt} className="tabular-nums">
                                        {new Date(peer.reviewedAt).toLocaleString("vi-VN", {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                          day: "2-digit",
                                          month: "2-digit",
                                          year: "numeric",
                                        })}
                                      </time>
                                    ) : (
                                      <span>Chưa ghi nhận thời gian</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <span className="font-semibold text-muted-foreground tabular-nums px-2.5 py-1 rounded-lg bg-card border border-border shrink-0">
                                {peer.totalScore.toFixed(1)} / 100 điểm
                              </span>
                            </div>

                            {peer.feedback && (
                              <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap border-s-2 border-border ps-3">
                                {peer.feedback}
                              </p>
                            )}

                            {peer.gradedCriteria && peer.gradedCriteria.length > 0 && (
                              <div className="pt-2 border-t border-border/60 space-y-1.5">
                                <p className="text-xs font-medium text-muted-foreground">
                                  Điểm theo tiêu chí
                                </p>
                                <div className="rounded-lg border border-border/70 bg-card divide-y divide-border/60">
                                  {peer.gradedCriteria.map((c) => (
                                    <div key={c.criteriaId} className="px-3 py-2 space-y-1">
                                      <div className="flex items-center justify-between gap-3">
                                        <span className="font-medium text-foreground leading-snug break-words">
                                          {c.title}
                                        </span>
                                        <span className="font-semibold text-foreground font-mono tabular-nums shrink-0">
                                          {c.scoreGiven}
                                          <span className="text-muted-foreground font-normal">
                                            {" "}
                                            / {c.maxScore}
                                          </span>
                                        </span>
                                      </div>
                                      {c.feedback && (
                                        <p className="text-xs italic text-muted-foreground leading-relaxed pl-2.5 border-s-2 border-border">
                                          &ldquo;{c.feedback}&rdquo;
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                )}
              </div>

              {/* RIGHT PANE: Rubric Grading Workbench (40%) */}
              <div className="md:w-[40%] flex flex-col min-h-0 bg-card">
                <div className="md:flex-1 md:overflow-y-auto md:overscroll-contain p-5 sm:p-6 space-y-5">
                  {/* Score Overview Banner */}
                  <div className="p-4 rounded-xl bg-surface-container-low border border-border/80 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        {isLockedByOther ? "Điểm dự thảo (chế độ xem)" : "Tổng điểm đánh giá"}
                      </span>
                      {isLockedByOther && (
                        <Badge variant="warning" size="sm">
                          <Lock className="size-3 text-warning-text" aria-hidden="true" />
                          <span>Chỉ đọc</span>
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-baseline gap-1.5 tabular-nums">
                      <span className="text-3xl font-bold text-foreground">
                        {currentTotalScore}
                      </span>
                      <span className="text-sm font-medium text-muted-foreground">
                        / {maxPossibleScore} điểm
                      </span>
                    </div>

                    <Progress.Linear
                      value={Math.min(100, (currentTotalScore / (maxPossibleScore || 1)) * 100)}
                    />
                  </div>

                  {/* Rubric Criteria List */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                      <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
                      <span>Tiêu chí đánh giá</span>
                    </h3>

                    {detail.rubricCriteria.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">
                        Bài tập này không cấu hình tiêu chí đánh giá riêng.
                      </p>
                    ) : (
                      detail.rubricCriteria.map((c) => {
                        const currentScore = criteriaScores[c.criteriaId] ?? 0;
                        return (
                          <div
                            key={c.criteriaId}
                            className="p-4 rounded-xl bg-background border border-border/80 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1 min-w-0 flex-1">
                                <h4 className="text-sm font-semibold text-foreground leading-snug break-words">
                                  {c.title}
                                </h4>
                                {c.description && (
                                  <p className="text-xs text-muted-foreground leading-relaxed">
                                    {c.description}
                                  </p>
                                )}
                              </div>

                              {mode === "view" || isLockedByOther ? (
                                <Badge variant="outlined" size="sm">
                                  <span className="font-mono tabular-nums">
                                    {currentScore} / {c.maxScore} điểm
                                  </span>
                                </Badge>
                              ) : (
                                <NumberField.Root
                                  min={0}
                                  max={c.maxScore}
                                  step={0.5}
                                  value={currentScore}
                                  onValueChange={(val) => {
                                    const clamped = Math.max(
                                      0,
                                      Math.min(c.maxScore, Number(val ?? 0)),
                                    );
                                    setCriteriaScores((prev) =>
                                      prev[c.criteriaId] === clamped
                                        ? prev
                                        : {
                                            ...prev,
                                            [c.criteriaId]: clamped,
                                          },
                                    );
                                  }}
                                  className="shrink-0"
                                >
                                  <NumberField.Group className="flex items-center rounded-lg border border-input bg-card px-2 py-1 focus-within:ring-2 focus-within:ring-ring focus-within:border-primary transition-colors">
                                    <NumberField.Input
                                      aria-label={`Điểm cho tiêu chí ${c.title}`}
                                      className="w-12 text-center text-xs font-semibold font-mono tabular-nums text-foreground bg-transparent outline-none"
                                    />
                                    <span className="text-xs font-medium font-mono tabular-nums text-muted-foreground select-none pl-0.5">
                                      / {c.maxScore}
                                    </span>
                                  </NumberField.Group>
                                </NumberField.Root>
                              )}
                            </div>

                            {/* Slider control */}
                            <Slider
                              min={0}
                              max={c.maxScore}
                              step={0.5}
                              value={currentScore}
                              disabled={isLockedByOther || mode === "view"}
                              onValueChange={(vals) => {
                                if (isLockedByOther || mode === "view") return;
                                const val = Array.isArray(vals) ? (vals[0] ?? 0) : Number(vals);
                                setCriteriaScores((prev) =>
                                  prev[c.criteriaId] === val
                                    ? prev
                                    : {
                                        ...prev,
                                        [c.criteriaId]: val,
                                      },
                                );
                              }}
                            />
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Pedagogical Feedback */}
                  <div className="space-y-2">
                    <label
                      htmlFor="pedagogical-feedback-input"
                      className="text-sm font-semibold text-foreground flex items-center gap-2 cursor-pointer"
                    >
                      <MessageSquare className="size-4 text-primary" aria-hidden="true" />
                      <span>Nhận xét cho học viên</span>
                    </label>
                    <Textarea
                      id="pedagogical-feedback-input"
                      rows={4}
                      placeholder={
                        isLockedByOther || mode === "view"
                          ? undefined
                          : "Ghi nhận ưu điểm và hướng dẫn chi tiết những điểm cần cải thiện…"
                      }
                      value={feedback}
                      disabled={isLockedByOther || mode === "view"}
                      onChange={(e) => setFeedback(e.target.value)}
                    />
                    {(isLockedByOther || mode === "view") && (
                      <p className="text-xs text-muted-foreground">
                        Bạn đang ở chế độ xem, không thể sửa đổi nhận xét.
                      </p>
                    )}
                  </div>
                </div>

                {/* Pinned Footer Action Buttons */}
                <div className="px-5 sm:px-6 py-3.5 border-t border-border/70 bg-card flex flex-col sm:flex-row items-center justify-between gap-2.5 shrink-0">
                  {mode === "grade" && !isLockedByOther && detail?.submission?.lockedByUserId ? (
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      onClick={handleReleaseTask}
                      disabled={releaseLockMutation.isPending || submitGradingMutation.isPending}
                      className="w-full sm:w-auto"
                    >
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      <span>Hủy giữ bài</span>
                    </Button>
                  ) : (
                    <div />
                  )}

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <Button
                      type="button"
                      variant="text"
                      size="sm"
                      onClick={handleClose}
                      disabled={submitGradingMutation.isPending}
                      className="w-full sm:w-auto"
                      title={
                        mode === "grade" && !isLockedByOther && detail?.submission?.lockedByUserId
                          ? "Đóng cửa sổ và tiếp tục giữ bài này để chấm sau"
                          : undefined
                      }
                    >
                      Đóng
                    </Button>

                    {mode === "view" ? (
                      !isLockedByOther && (
                        <Button
                          type="button"
                          variant="filled"
                          size="sm"
                          onClick={handleSwitchToGrading}
                          disabled={claimTaskMutation.isPending}
                          className="w-full sm:w-auto"
                        >
                          <PenLine className="size-4" aria-hidden="true" />
                          <span>Tiếp nhận &amp; chấm bài</span>
                        </Button>
                      )
                    ) : isLockedByOther ? (
                      <Button
                        type="button"
                        variant="outlined"
                        size="sm"
                        disabled
                        className="w-full sm:w-auto"
                      >
                        <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          Đang khóa bởi {detail?.submission?.lockedByName || "đồng nghiệp"}
                        </span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="filled"
                        size="sm"
                        onClick={handleSubmitGrading}
                        disabled={submitGradingMutation.isPending}
                        className="w-full sm:w-auto"
                      >
                        <CheckCircle2 className="size-4" aria-hidden="true" />
                        <span>
                          {submitGradingMutation.isPending ? "Đang lưu điểm…" : "Chấm điểm"}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </Dialog.Content>
    </Dialog>
  );
}
