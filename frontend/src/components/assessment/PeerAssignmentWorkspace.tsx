"use client";

import React, { useCallback, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { AssessmentService } from "@/gen/assessment/v1/assessment_pb";
import { EssayGradingMode } from "@/gen/catalog/v1/catalog_pb";
import { useMyPeerSubmissionStatusQuery } from "@/lib/query_hooks";
import { useToast } from "@/components/ui/Toast";
import { AlertDialog } from "@/components/ui/AlertDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Slider } from "@/components/ui/Slider";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  Check,
  Lock,
  Send,
  ExternalLink,
  Users,
  BookOpen,
  FileText,
  HelpCircle,
  Clock,
  Award,
  MessageSquare,
  CheckCircle2,
  ChevronDown,
  Flag,
  Loader2,
} from "lucide-react";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { renderMarkdown } from "@/components/ai/AIChatMarkdownRenderer";
import { cn, getSafeExternalUrl } from "@/lib/utils";

const MAX_PEER_SUBMISSION_ATTEMPTS = 3;
const DEFAULT_REQUIRED_PEER_REVIEWS = 3;
const MIN_PEER_SUBMISSION_TEXT_LENGTH = 10;
const MIN_PEER_REVIEW_FEEDBACK_LENGTH = 20;
const MAX_APPEAL_WINDOW_DAYS = 7;
const DEFAULT_PASSING_THRESHOLD = 80;

interface AppealStatusInfo {
  label: string;
  variant: "warning" | "success";
  description: string;
  isResolved: boolean;
}

function getAppealStatusInfo(status?: string): AppealStatusInfo {
  const normalized = (status || "").toUpperCase();
  if (normalized === "RESOLVED") {
    return {
      label: "Đã giải quyết",
      variant: "success",
      description: "Đơn phúc khảo đã được giải quyết xong. Điểm số chính thức đã được cập nhật.",
      isResolved: true,
    };
  }
  return {
    label: "Đang chờ xem xét",
    variant: "warning",
    description:
      "Đơn phúc khảo của bạn đã được gửi thành công. Vui lòng chờ Giảng viên / Trợ giảng thẩm định lại bài làm và phản hồi kết quả.",
    isResolved: false,
  };
}

interface PeerAssignmentWorkspaceProps {
  itemId: string;
  title?: string;
  userId?: string;
  instructionsMarkdown?: string;
  rubricCriteriaJson?: string;
  essayGradingMode?: EssayGradingMode;
  requiredPeerReviews?: number;
  essayMaxAttempts?: number;
}

interface PeerItem {
  reviewId: string;
  submissionUrl: string;
  textContent: string;
  feedback: string;
  rubricCriteria: {
    criteriaId: string;
    title: string;
    maxScore: number;
    scoreGiven: number;
    description?: string;
  }[];
}

interface RubricPreviewItem {
  criteriaId: string;
  title: string;
  maxScore: number;
  description: string;
}

export function PeerAssignmentWorkspace({
  itemId,
  title,
  userId: _userId,
  instructionsMarkdown,
  rubricCriteriaJson,
  essayGradingMode: propGradingMode,
  requiredPeerReviews: propRequiredReviews,
  essayMaxAttempts: propMaxAttempts,
}: PeerAssignmentWorkspaceProps) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const { data: statusData, isLoading: isLoadingStatus } = useMyPeerSubmissionStatusQuery(itemId);

  const hasSubmitted = Boolean(statusData?.hasSubmission);
  const submissionId = statusData?.submissionId || "";
  const gradingModeStr =
    statusData?.essayGradingMode ||
    (propGradingMode === EssayGradingMode.INSTRUCTOR_ONLY ? "INSTRUCTOR_ONLY" : "PEER_REVIEW");
  const isInstructorOnly = gradingModeStr === "INSTRUCTOR_ONLY";
  const dutyStatus =
    statusData?.reviewDutyStatus || (isInstructorOnly ? "NOT_APPLICABLE" : "PENDING");
  const completedReviews = statusData?.reviewsCompletedByUser ?? 0;
  const targetReviews =
    statusData?.targetReviewsRequired ??
    (isInstructorOnly
      ? 0
      : propRequiredReviews && propRequiredReviews > 0
        ? propRequiredReviews
        : DEFAULT_REQUIRED_PEER_REVIEWS);
  const attemptNumber = statusData?.attemptNumber ?? 0;
  const maxAttempts =
    statusData?.maxAttempts && statusData.maxAttempts > 0
      ? statusData.maxAttempts
      : propMaxAttempts && propMaxAttempts > 0
        ? propMaxAttempts
        : MAX_PEER_SUBMISSION_ATTEMPTS;
  const maxAttemptsReached = attemptNumber >= maxAttempts;
  const scoreLockedByDuty =
    !isInstructorOnly &&
    dutyStatus !== "COMPLETED" &&
    dutyStatus !== "WAIVED_EMPTY_POOL" &&
    dutyStatus !== "NOT_APPLICABLE";

  const [activeTab, setActiveTab] = useState<"submit" | "grade" | "appeal">("submit");
  const [draftSubmissionUrl, setDraftSubmissionUrl] = useState<string | null>(null);
  const [draftTextContent, setDraftTextContent] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const displayedSubmissionUrl = draftSubmissionUrl ?? statusData?.submissionUrl ?? "";
  const displayedTextContent = draftTextContent ?? statusData?.textContent ?? "";

  const [peerItems, setPeerItems] = useState<PeerItem[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [hasFetchedReviews, setHasFetchedReviews] = useState(false);

  const [appealReason, setAppealReason] = useState("");
  const [isSubmittingGrade, setIsSubmittingGrade] = useState<Record<number, boolean>>({});
  const [isSubmittingAppeal, setIsSubmittingAppeal] = useState(false);

  // Report abnormal peer review state (BR_PEER_005)
  const [reportingReview, setReportingReview] = useState<{
    reviewId: string;
    feedbackLabel: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);
  const [showPeerFeedbacksOverride, setShowPeerFeedbacksOverride] = useState(false);
  const [isResubmitConfirmOpen, setIsResubmitConfirmOpen] = useState(false);

  const normalizedGradeSource = (statusData?.gradeSource || "").toUpperCase();
  const isStaffGraded = normalizedGradeSource === "INSTRUCTOR" || normalizedGradeSource === "TA";
  const passingThreshold =
    statusData?.passingThresholdPercent && statusData.passingThresholdPercent > 0
      ? statusData.passingThresholdPercent
      : DEFAULT_PASSING_THRESHOLD;
  const isPassed = Boolean(
    statusData?.isGraded && !scoreLockedByDuty && statusData.finalScore >= passingThreshold,
  );
  const isPendingStaffReview =
    !statusData?.isGraded && (statusData?.status || "").toUpperCase() === "PENDING_STAFF_REVIEW";
  const hasPendingAppeal = (statusData?.appealStatus || "").toUpperCase() === "PENDING";
  const isResubmitLocked = maxAttemptsReached || isPendingStaffReview || hasPendingAppeal;
  const staffGradedCriteria = statusData?.staffGradedCriteria ?? [];

  const handleSubmitPeerReport = async () => {
    if (!reportingReview) return;
    const cleanReason = reportReason.trim();
    if (cleanReason.length < MIN_PEER_REVIEW_FEEDBACK_LENGTH) {
      toast.error(
        `Vui lòng mô tả lý do báo cáo chi tiết (tối thiểu ${MIN_PEER_REVIEW_FEEDBACK_LENGTH} ký tự).`,
      );
      return;
    }
    setIsSubmittingReport(true);
    try {
      const client = getRpcClient(AssessmentService);
      const res = await client.reportPeerReview({
        reviewId: reportingReview.reviewId,
        reportReason: cleanReason,
      });
      if (res.success) {
        toast.success(
          res.message ||
            "Đã gửi báo cáo lượt chấm chéo bất thường tới Trợ giảng/Giảng viên xem xét.",
        );
        setReportingReview(null);
        setReportReason("");
        await queryClient.invalidateQueries({ queryKey: ["myPeerSubmissionStatus", itemId] });
      } else {
        toast.error(res.message || "Không thể gửi báo cáo lượt chấm chéo.");
      }
    } catch (err) {
      toast.error(mapConnectError(err, "Không thể gửi báo cáo lượt chấm chéo."));
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const resolvedTitle = title || statusData?.assignmentTitle || "Bài tập Tự luận";
  const resolvedInstructions = instructionsMarkdown || statusData?.assignmentInstructions || "";

  const referenceRubrics: RubricPreviewItem[] = useMemo(() => {
    if (statusData?.rubricCriteria && statusData.rubricCriteria.length > 0) {
      return statusData.rubricCriteria.map((r) => ({
        criteriaId: r.criteriaId,
        title: r.title,
        maxScore: r.maxScore || 10,
        description: r.description || "",
      }));
    }
    if (!rubricCriteriaJson || !rubricCriteriaJson.trim()) return [];
    try {
      let parsed = JSON.parse(rubricCriteriaJson);
      if (typeof parsed === "string") parsed = JSON.parse(parsed);
      if (Array.isArray(parsed)) {
        return parsed.map((item, idx) => ({
          criteriaId: String(item.criteria_id || item.criteriaId || item.id || `c${idx + 1}`),
          title: String(item.title || ""),
          maxScore: Number(item.max_score || item.maxScore || 10),
          description: String(item.description || ""),
        }));
      }
    } catch {
      // ignore parse error
    }
    return [];
  }, [rubricCriteriaJson, statusData?.rubricCriteria]);

  const fetchReviews = useCallback(async () => {
    if (isInstructorOnly) return;
    setIsLoadingReviews(true);
    try {
      const client = getRpcClient(AssessmentService);
      const res = await client.getPeerReviewsToGrade({ itemId });
      setHasFetchedReviews(true);
      if (res.itemsToGrade && res.itemsToGrade.length > 0) {
        setPeerItems(
          res.itemsToGrade.map((item) => ({
            reviewId: item.reviewId,
            submissionUrl: item.submissionUrl,
            textContent: item.textContent,
            feedback: "",
            rubricCriteria: item.rubricCriteria.map((c) => ({
              criteriaId: c.criteriaId,
              title: c.title,
              maxScore: c.maxScore || 10,
              scoreGiven: c.scoreGiven || 0,
              description: c.description || "",
            })),
          })),
        );
      } else {
        setPeerItems([]);
      }
    } catch (err) {
      setPeerItems([]);
      const msg = mapConnectError(err, "Không thể tải danh sách bài bạn học để chấm.");
      toast.error(msg);
    } finally {
      setIsLoadingReviews(false);
    }
  }, [isInstructorOnly, itemId, toast]);

  const refreshStatus = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["myPeerSubmissionStatus", itemId] });
    await queryClient.invalidateQueries({ queryKey: ["courseProgress"] });
  }, [itemId, queryClient]);

  const validateSubmissionInputs = (): { trimmedUrl: string; trimmedText: string } | null => {
    const trimmedUrl = displayedSubmissionUrl.trim();
    const trimmedText = displayedTextContent.trim();
    if (!trimmedUrl && !trimmedText) {
      toast.error("Vui lòng cung cấp liên kết bài làm hoặc nội dung bài tự luận.");
      return null;
    }
    if (trimmedUrl && !getSafeExternalUrl(trimmedUrl)) {
      toast.error("Liên kết nộp bài phải là URL đầy đủ bắt đầu bằng http:// hoặc https://.");
      return null;
    }
    if (!trimmedUrl && trimmedText.length < MIN_PEER_SUBMISSION_TEXT_LENGTH) {
      toast.error(
        `Nội dung bài tự luận phải có ít nhất ${MIN_PEER_SUBMISSION_TEXT_LENGTH} ký tự khi không đính kèm liên kết.`,
      );
      return null;
    }
    return { trimmedUrl, trimmedText };
  };

  const executeSubmitAssignment = async () => {
    const validated = validateSubmissionInputs();
    if (!validated) return;
    setIsResubmitConfirmOpen(false);
    setIsSubmitting(true);
    try {
      const client = getRpcClient(AssessmentService);
      const res = await client.submitPeerAssignment({
        itemId,
        submissionUrl: validated.trimmedUrl,
        textContent: validated.trimmedText,
      });

      setDraftSubmissionUrl(null);
      setDraftTextContent(null);
      await refreshStatus();

      toast.success(res.statusMessage || "Nộp bài tự luận thành công!");
      if (!isInstructorOnly) {
        setActiveTab("grade");
        void fetchReviews();
      }
    } catch (err) {
      const msg = mapConnectError(err, "Nộp bài tự luận thất bại. Vui lòng thử lại.");
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitAssignment = () => {
    if (!validateSubmissionInputs()) return;
    if (hasSubmitted) {
      setIsResubmitConfirmOpen(true);
      return;
    }
    void executeSubmitAssignment();
  };

  const handleTabClick = (tab: "submit" | "grade" | "appeal") => {
    if (tab === "grade" && isInstructorOnly) return;
    if ((tab === "grade" || tab === "appeal") && !hasSubmitted) {
      toast.error(
        isInstructorOnly
          ? "Vui lòng nộp bài ở Bước 1 trước khi xem hoặc gửi yêu cầu phúc khảo điểm."
          : "Bạn cần nộp bài ở Bước 1 trước khi mở khóa phần chấm bài của bạn học.",
      );
      return;
    }
    setActiveTab(tab);
    if (tab === "grade" && hasSubmitted && !isInstructorOnly && !hasFetchedReviews) {
      void fetchReviews();
    }
  };

  const handleScoreChange = (itemIdx: number, critIdx: number, newScore: number) => {
    setPeerItems((prev) =>
      prev.map((peer, pIdx) =>
        pIdx !== itemIdx
          ? peer
          : {
              ...peer,
              rubricCriteria: peer.rubricCriteria.map((c, cIdx) =>
                cIdx !== critIdx ? c : { ...c, scoreGiven: newScore },
              ),
            },
      ),
    );
  };

  const handleFeedbackChange = (itemIdx: number, feedback: string) => {
    setPeerItems((prev) =>
      prev.map((peer, pIdx) => (pIdx !== itemIdx ? peer : { ...peer, feedback })),
    );
  };

  const handleSubmitPeerGrade = async (itemIdx: number) => {
    const item = peerItems[itemIdx];
    if (!item) return;
    const overallFeedback = item.feedback.trim();
    if (overallFeedback.length < MIN_PEER_REVIEW_FEEDBACK_LENGTH) {
      toast.error(
        `Vui lòng nhập nhận xét tổng hợp cho bạn học (tối thiểu ${MIN_PEER_REVIEW_FEEDBACK_LENGTH} ký tự).`,
      );
      return;
    }
    setIsSubmittingGrade((prev) => ({ ...prev, [itemIdx]: true }));
    try {
      const client = getRpcClient(AssessmentService);
      const res = await client.submitPeerReviewGrade({
        reviewId: item.reviewId,
        feedback: overallFeedback,
        gradedCriteria: item.rubricCriteria.map((c) => ({
          criteriaId: c.criteriaId,
          title: c.title,
          maxScore: c.maxScore,
          scoreGiven: c.scoreGiven,
          feedback: "",
          description: c.description || "",
        })),
      });
      toast.success(res.message || "Nộp điểm đánh giá bạn học thành công!");
      setPeerItems((prev) => prev.filter((_, idx) => idx !== itemIdx));
      await refreshStatus();
    } catch (err) {
      const msg = mapConnectError(err, "Nộp điểm đánh giá bạn học thất bại. Vui lòng thử lại.");
      toast.error(msg);
    } finally {
      setIsSubmittingGrade((prev) => ({ ...prev, [itemIdx]: false }));
    }
  };

  const handleSubmitAppeal = async () => {
    if (!appealReason.trim()) {
      toast.error("Vui lòng nhập lý do phúc khảo / khiếu nại điểm chi tiết.");
      return;
    }
    if (!submissionId) {
      toast.error("Không tìm thấy mã bài nộp để gửi khiếu nại.");
      return;
    }
    setIsSubmittingAppeal(true);
    try {
      const client = getRpcClient(AssessmentService);
      const res = await client.submitGradeAppeal({
        submissionId,
        appealReason: appealReason.trim(),
      });
      const appealInfo = getAppealStatusInfo(res.appealStatus);
      toast.success(`Đã gửi yêu cầu phúc khảo thành công (${appealInfo.label}).`);
      setAppealReason("");
      await refreshStatus();
    } catch (err) {
      const msg = mapConnectError(
        err,
        "Gửi đơn phúc khảo điểm thất bại. Vui lòng kiểm tra lại điều kiện nộp đơn.",
      );
      toast.error(msg);
    } finally {
      setIsSubmittingAppeal(false);
    }
  };

  const renderGradeSourceLabel = (source: string) => {
    if (source === "INSTRUCTOR") return "Giảng viên chấm";
    if (source === "TA") return "Trợ giảng chấm";
    if (source === "PEER") return "Bạn học chấm chéo";
    return "Chờ chấm điểm";
  };

  if (isLoadingStatus) {
    return (
      <div className="w-full max-w-5xl mx-auto space-y-4 py-4">
        <Skeleton className="h-14 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="w-full flex-1 flex flex-col min-h-0 font-sans space-y-5 max-w-5xl mx-auto">
      {/* ═══ Header & Step Navigation ═══ */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="secondary" size="sm">
              {isInstructorOnly ? (
                <Award className="size-3.5" aria-hidden="true" />
              ) : (
                <Users className="size-3.5" aria-hidden="true" />
              )}
              <span>Bài tập tự luận</span>
            </Badge>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-foreground" title={resolvedTitle}>
            {resolvedTitle}
          </h2>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          tabIndex={-1}
          aria-label="Các bước bài tập tự luận"
          onKeyDown={(e) => {
            const tabs = Array.from(
              e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
            );
            const currentIndex = tabs.findIndex((el) => el === document.activeElement);
            if (currentIndex === -1 || tabs.length < 2) return;
            let nextIndex = currentIndex;
            if (e.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
            else if (e.key === "ArrowLeft")
              nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
            else if (e.key === "Home") nextIndex = 0;
            else if (e.key === "End") nextIndex = tabs.length - 1;
            else return;
            e.preventDefault();
            tabs[nextIndex]?.focus();
            tabs[nextIndex]?.click();
          }}
          className="flex items-center gap-1 bg-surface-container-low p-1 rounded-xl border border-border/60 shrink-0 self-start lg:self-center flex-wrap"
        >
          <Button
            id="peer-tab-submit"
            role="tab"
            tabIndex={activeTab === "submit" ? 0 : -1}
            aria-selected={activeTab === "submit"}
            aria-controls="peer-tabpanel-submit"
            type="button"
            variant={activeTab === "submit" ? "tonal" : "text"}
            shape="square"
            size="xs"
            onClick={() => handleTabClick("submit")}
          >
            <span>1. Bài nộp &amp; kết quả</span>
            {hasSubmitted && <Check aria-hidden="true" className="size-3.5 text-success" />}
          </Button>

          {!isInstructorOnly && (
            <Button
              id="peer-tab-grade"
              role="tab"
              tabIndex={activeTab === "grade" ? 0 : -1}
              aria-selected={activeTab === "grade"}
              aria-controls="peer-tabpanel-grade"
              type="button"
              variant={activeTab === "grade" ? "tonal" : "text"}
              shape="square"
              size="xs"
              disabled={!hasSubmitted}
              onClick={() => handleTabClick("grade")}
            >
              <span>2. Chấm bài bạn học</span>
              {!hasSubmitted ? (
                <Lock aria-hidden="true" className="size-3 text-muted-foreground" />
              ) : (
                <span className="px-1.5 rounded-full text-xs bg-primary-container text-on-primary-container font-semibold tabular-nums">
                  {targetReviews === 0 && dutyStatus === "WAITING_POOL"
                    ? "Đang chờ bài"
                    : `${completedReviews}/${targetReviews}`}
                </span>
              )}
            </Button>
          )}

          <Button
            id="peer-tab-appeal"
            role="tab"
            tabIndex={activeTab === "appeal" ? 0 : -1}
            aria-selected={activeTab === "appeal"}
            aria-controls="peer-tabpanel-appeal"
            type="button"
            variant={activeTab === "appeal" ? "tonal" : "text"}
            shape="square"
            size="xs"
            disabled={!hasSubmitted}
            onClick={() => handleTabClick("appeal")}
          >
            <span>{isInstructorOnly ? "2. Phúc khảo điểm" : "3. Khiếu nại điểm"}</span>
            {!hasSubmitted && <Lock aria-hidden="true" className="size-3 text-muted-foreground" />}
          </Button>
        </div>
      </div>

      {/* ═══ Tab 1: Submit Assignment & View Results ═══ */}
      {activeTab === "submit" && (
        <div
          id="peer-tabpanel-submit"
          role="tabpanel"
          aria-labelledby="peer-tab-submit"
          className="space-y-5"
        >
          {/* Grading Result / Status Panel */}
          {hasSubmitted && statusData && (
            <section className="p-5 rounded-2xl border border-border/80 bg-card space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {statusData.isGraded && !scoreLockedByDuty ? (
                      <CheckCircle2
                        className={cn(
                          "size-4 shrink-0",
                          isPassed ? "text-success" : "text-warning-text",
                        )}
                        aria-hidden="true"
                      />
                    ) : isPendingStaffReview ? (
                      <Clock className="size-4 shrink-0 text-warning-text" aria-hidden="true" />
                    ) : (
                      <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    )}
                    <h3 className="text-sm font-semibold text-foreground">
                      Trạng thái bài nộp (Lần #{attemptNumber})
                    </h3>
                    {statusData.isGraded && !scoreLockedByDuty ? (
                      <Badge variant={isPassed ? "success" : "warning"} size="sm">
                        {isPassed ? "Đạt" : "Chưa đạt"}
                      </Badge>
                    ) : isPendingStaffReview ? (
                      <Badge variant="warning" size="sm">
                        Chờ giảng viên thẩm định
                      </Badge>
                    ) : (
                      <Badge variant={statusData.isGraded ? "success" : "muted"} size="sm">
                        {statusData.isGraded ? "Đã có điểm" : "Đang chờ chấm"}
                      </Badge>
                    )}
                  </div>
                  {statusData.isGraded && !scoreLockedByDuty && (
                    <div className="flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                      <span className="tabular-nums">Đạt từ {passingThreshold} / 100 điểm</span>
                      {statusData.publishedAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <time dateTime={statusData.publishedAt} className="tabular-nums">
                            Công bố{" "}
                            {new Date(statusData.publishedAt).toLocaleDateString("vi-VN", {
                              hour: "2-digit",
                              minute: "2-digit",
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                            })}
                          </time>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {statusData.isGraded && !scoreLockedByDuty ? (
                  <div className="flex items-center gap-2.5 shrink-0">
                    <Badge variant="outlined" size="sm">
                      {renderGradeSourceLabel(statusData.gradeSource)}
                    </Badge>
                    <span
                      className={cn(
                        "text-lg font-bold font-mono tabular-nums",
                        isPassed ? "text-success" : "text-warning-text",
                      )}
                    >
                      {statusData.finalScore.toFixed(1)}
                      <span className="text-xs font-normal text-muted-foreground"> / 100</span>
                    </span>
                  </div>
                ) : !scoreLockedByDuty && statusData.bestPublishedScore > 0 ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>Điểm cao nhất đã ghi nhận:</span>
                    <span className="font-mono font-bold tabular-nums text-primary">
                      {statusData.bestPublishedScore.toFixed(1)} / 100
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Staff Grading Breakdown & Feedback (primary focus when graded by instructor/TA) */}
              {!scoreLockedByDuty &&
                (statusData.staffFeedback || staffGradedCriteria.length > 0) && (
                  <div className="rounded-xl border border-border/70 bg-surface-container-lowest p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="font-semibold text-foreground flex items-center gap-1.5">
                        <MessageSquare className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Đánh giá từ giảng viên / trợ giảng</span>
                      </div>
                      {isStaffGraded && (
                        <span className="font-mono font-bold tabular-nums text-foreground text-sm">
                          {statusData.finalScore.toFixed(1)}
                          <span className="text-xs font-normal text-muted-foreground"> / 100</span>
                        </span>
                      )}
                    </div>

                    {statusData.staffFeedback && (
                      <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed border-s-2 border-s-primary ps-3">
                        {statusData.staffFeedback}
                      </p>
                    )}

                    {staffGradedCriteria.length > 0 && (
                      <div className="divide-y divide-border/50 border-t border-border/50 pt-1">
                        {staffGradedCriteria.map((c) => (
                          <div
                            key={c.criteriaId}
                            className="py-1.5 flex items-baseline justify-between gap-4 text-xs"
                          >
                            <span className="text-muted-foreground">{c.title}</span>
                            <span className="font-mono font-medium tabular-nums text-foreground shrink-0">
                              {c.scoreGiven} / {c.maxScore}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

              {/* Next Action guidance when graded & below passing threshold */}
              {statusData.isGraded && !scoreLockedByDuty && !isPassed && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-2.5 rounded-e-xl bg-surface-container-low border-s-2 border-s-warning text-xs text-muted-foreground">
                  <span>
                    {!maxAttemptsReached
                      ? `Bài làm chưa đạt ngưỡng ${passingThreshold}/100 điểm. Bạn còn ${maxAttempts - attemptNumber} lượt nộp lại ở phần Bài làm của bạn bên dưới.`
                      : `Bài làm chưa đạt ngưỡng ${passingThreshold}/100 điểm và đã hết lượt nộp lại.`}
                  </span>
                  {statusData.canAppeal && !statusData.appealStatus && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outlined"
                      onClick={() => handleTabClick("appeal")}
                      className="shrink-0"
                    >
                      Gửi khiếu nại điểm
                    </Button>
                  )}
                </div>
              )}

              {/* Anonymous Peer Feedbacks (expanded when Peer is official; collapsed by default when Staff overrode) */}
              {!scoreLockedByDuty &&
                !isInstructorOnly &&
                statusData.peerFeedbacks &&
                statusData.peerFeedbacks.length > 0 && (
                  <div className="space-y-2.5">
                    {isStaffGraded ? (
                      <div className="flex items-center justify-between gap-2">
                        <Button
                          type="button"
                          variant="text"
                          size="xs"
                          aria-expanded={showPeerFeedbacksOverride}
                          onClick={() => setShowPeerFeedbacksOverride((prev) => !prev)}
                        >
                          <ChevronDown
                            className={cn(
                              "size-3.5 transition-transform duration-[var(--duration-fast)] ease-[var(--ease-default)]",
                              showPeerFeedbacksOverride && "rotate-180",
                            )}
                            aria-hidden="true"
                          />
                          <span>
                            {showPeerFeedbacksOverride
                              ? `Ẩn phản hồi tham khảo từ bạn học (${statusData.peerFeedbacks.length})`
                              : `Xem ${statusData.peerFeedbacks.length} phản hồi tham khảo từ bạn học`}
                          </span>
                        </Button>
                      </div>
                    ) : (
                      <h4 className="text-xs font-semibold text-muted-foreground">
                        Phản hồi ẩn danh từ bạn học ({statusData.peerFeedbacks.length})
                      </h4>
                    )}

                    <div
                      className="ai-smooth-collapse"
                      data-open={!isStaffGraded || showPeerFeedbacksOverride ? "true" : "false"}
                    >
                      <div className="ai-smooth-collapse-inner">
                        <div className="rounded-xl border border-border/70 divide-y divide-border/60 bg-surface-container-lowest">
                          {statusData.peerFeedbacks.map((fb, idx) => (
                            <div
                              key={`${fb.feedbackLabel}-${idx}`}
                              className="p-4 space-y-3 text-xs"
                            >
                              <div className="flex items-center justify-between gap-3 flex-wrap">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-foreground">
                                    {fb.feedbackLabel}
                                  </span>
                                  {fb.submittedAt && (
                                    <time
                                      dateTime={fb.submittedAt}
                                      className="text-xs text-muted-foreground tabular-nums"
                                    >
                                      {new Date(fb.submittedAt).toLocaleDateString("vi-VN", {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                        day: "2-digit",
                                        month: "2-digit",
                                        year: "numeric",
                                      })}
                                    </time>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono font-bold tabular-nums text-foreground text-sm">
                                    {fb.totalScore.toFixed(1)}
                                    <span className="text-xs font-normal text-muted-foreground">
                                      {" "}
                                      / 100
                                    </span>
                                  </span>
                                  {fb.reviewId && !isStaffGraded && (
                                    <Button
                                      type="button"
                                      variant="text"
                                      size="xs"
                                      onClick={() => {
                                        setReportingReview({
                                          reviewId: fb.reviewId,
                                          feedbackLabel: fb.feedbackLabel,
                                        });
                                        setReportReason("");
                                      }}
                                      title="Báo cáo lượt chấm chéo không khách quan"
                                    >
                                      <Flag className="size-3.5" aria-hidden="true" />
                                      <span>Báo cáo</span>
                                    </Button>
                                  )}
                                </div>
                              </div>

                              {fb.feedback && (
                                <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap border-s-2 border-border ps-3">
                                  {fb.feedback}
                                </p>
                              )}

                              {fb.gradedCriteria && fb.gradedCriteria.length > 0 && (
                                <div className="divide-y divide-border/50 border-t border-border/50 pt-1">
                                  {fb.gradedCriteria.map((c) => (
                                    <div key={c.criteriaId} className="py-1.5 space-y-1">
                                      <div className="flex items-baseline justify-between gap-4 text-xs">
                                        <span className="text-muted-foreground">{c.title}</span>
                                        <span className="font-mono font-medium tabular-nums text-foreground shrink-0">
                                          {c.scoreGiven} / {c.maxScore}
                                        </span>
                                      </div>
                                      {c.feedback && (
                                        <p className="text-xs italic text-muted-foreground leading-relaxed border-s-2 border-border ps-2.5">
                                          &ldquo;{c.feedback}&rdquo;
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

              {/* Pending Staff Review notice (outlier or reported peer review) */}
              {isPendingStaffReview && (
                <div className="px-3.5 py-2.5 rounded-e-xl bg-surface-container-low border-s-2 border-s-warning text-xs text-muted-foreground leading-relaxed">
                  Bài làm của bạn đang được chuyển tới giảng viên / trợ giảng thẩm định lại (do điểm
                  chấm chéo có độ chênh lệch cao hoặc có yêu cầu rà soát). Điểm chính thức sẽ hiển
                  thị ngay khi hoàn tất.
                </div>
              )}

              {/* Waiting for more peer reviews after learner completed their own duty */}
              {!isInstructorOnly &&
                !statusData.isGraded &&
                !isPendingStaffReview &&
                !scoreLockedByDuty && (
                  <p className="text-xs text-muted-foreground flex items-center gap-2">
                    <Clock className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">
                      Bài làm của bạn hiện đã nhận {statusData.peerFeedbacks?.length ?? 0}/
                      {targetReviews} lượt chấm chéo. Điểm chính thức sẽ tự động công bố khi đủ{" "}
                      {targetReviews} lượt chấm hoặc khi giảng viên chấm trực tiếp.
                    </span>
                  </p>
                )}

              {/* Dual-Release / Peer Duty Guidance */}
              {isInstructorOnly && !statusData.isGraded && (
                <p className="text-xs text-muted-foreground flex items-center gap-2">
                  <Clock className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>
                    Bài làm của bạn đã được gửi tới giảng viên / trợ giảng. Điểm số và nhận xét sẽ
                    hiển thị tại đây ngay sau khi chấm xong.
                  </span>
                </p>
              )}

              {!isInstructorOnly && dutyStatus === "WAITING_POOL" && (
                <p className="text-xs text-muted-foreground flex items-center gap-2">
                  <Clock className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>
                    {statusData.isGraded
                      ? "Bài của bạn đã có điểm. Điểm chi tiết sẽ hiển thị sau khi hoàn tất chấm bài bạn học hoặc hết thời gian chờ."
                      : "Hiện chưa có thêm bài làm mới của bạn học khác để bạn chấm. Khi có bài mới hoặc hết thời gian chờ, hệ thống sẽ tự động cập nhật."}
                  </span>
                </p>
              )}

              {!isInstructorOnly && dutyStatus === "PENDING" && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-2.5 rounded-e-xl bg-surface-container-low border-s-2 border-s-warning text-xs text-muted-foreground">
                  <span>
                    {statusData.isGraded
                      ? `Bài của bạn đã có điểm. Hãy hoàn thành chấm thêm ${Math.max(1, targetReviews - completedReviews)} bài của bạn học ở mục 2. Chấm bài bạn học để xem điểm.`
                      : `Vui lòng chấm ${Math.max(1, targetReviews - completedReviews)} bài làm của bạn học ở mục 2. Chấm bài bạn học để hoàn tất phần đánh giá.`}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="tonal"
                    onClick={() => handleTabClick("grade")}
                    className="shrink-0"
                  >
                    Chấm bài bạn học ngay
                  </Button>
                </div>
              )}
            </section>
          )}

          {/* Assignment Instructions / Prompt */}
          {resolvedInstructions && (
            <section className="p-5 rounded-2xl bg-card border border-border/80 space-y-2.5">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <BookOpen className="size-4 text-primary shrink-0" aria-hidden="true" />
                <span>Yêu cầu và đề bài</span>
              </h3>
              <div className="text-xs text-foreground prose prose-sm dark:prose-invert max-w-none leading-relaxed">
                {renderMarkdown(resolvedInstructions)}
              </div>
            </section>
          )}

          {/* Reference Rubric Preview */}
          {referenceRubrics.length > 0 && (
            <section className="p-5 rounded-2xl bg-card border border-border/80 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <HelpCircle className="size-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Tiêu chí đánh giá tham khảo</span>
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {referenceRubrics.length} tiêu chí
                </span>
              </div>
              <div className="divide-y divide-border/60">
                {referenceRubrics.map((r, rIdx) => (
                  <div
                    key={r.criteriaId || rIdx}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-semibold text-foreground">{r.title}</p>
                      {r.description && (
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          {r.description}
                        </p>
                      )}
                    </div>
                    <span className="text-xs font-mono font-semibold tabular-nums text-muted-foreground shrink-0">
                      {r.maxScore} điểm
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Submission Form */}
          <section className="p-5 rounded-2xl bg-card border border-border/80 space-y-4">
            <h3 className="text-sm font-semibold text-foreground">Bài làm của bạn</h3>

            <Input
              label="Đường dẫn liên kết bài làm / sản phẩm (URL)"
              type="url"
              inputMode="url"
              value={displayedSubmissionUrl}
              onChange={(e) => setDraftSubmissionUrl(e.target.value)}
              disabled={isResubmitLocked}
              placeholder="https://figma.com/file/... hoặc https://github.com/username/project"
            />

            <Textarea
              label="Bản tóm tắt dự án / nội dung bài tự luận"
              value={displayedTextContent}
              onChange={(e) => setDraftTextContent(e.target.value)}
              disabled={isResubmitLocked}
              rows={5}
              placeholder="Mô tả tóm tắt giải pháp, lập luận chính và các kết quả đạt được…"
            />

            {isResubmitLocked ? (
              <div className="flex items-center gap-2 rounded-xl bg-surface-container-low px-3.5 py-2.5 text-xs text-muted-foreground">
                <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  {hasPendingAppeal
                    ? "Bài tập đang có đơn khiếu nại chờ xử lý. Bạn không thể nộp lại trong thời gian này."
                    : isPendingStaffReview
                      ? "Bài tập đang chờ giảng viên / trợ giảng thẩm định. Vui lòng đợi kết quả trước khi nộp lại."
                      : maxAttempts <= 1
                        ? "Bạn đã hoàn thành lượt nộp duy nhất cho bài tập này."
                        : `Bạn đã sử dụng hết ${attemptNumber}/${maxAttempts} lượt nộp bài (bao gồm ${maxAttempts - 1} lượt nộp lại).`}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-3 flex-wrap pt-1">
                <Button
                  type="button"
                  onClick={handleSubmitAssignment}
                  disabled={isSubmitting}
                  size="sm"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      <span>Đang nộp…</span>
                    </>
                  ) : (
                    <>
                      <Send aria-hidden="true" className="size-3.5" />
                      <span>
                        {hasSubmitted
                          ? `Nộp lại bài tập (Lần ${attemptNumber + 1}/${maxAttempts})`
                          : "Nộp bài tập"}
                      </span>
                    </>
                  )}
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {maxAttempts <= 1
                    ? "Bài tập chỉ cho phép nộp 1 lần."
                    : hasSubmitted
                      ? `Còn lại ${maxAttempts - attemptNumber} lượt nộp lại.`
                      : `Cho phép nộp lại tối đa ${maxAttempts - 1} lần.`}
                </span>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ═══ Tab 2: Grade Peers (Only for PEER_REVIEW mode) ═══ */}
      {!isInstructorOnly && activeTab === "grade" && (
        <div
          id="peer-tabpanel-grade"
          role="tabpanel"
          aria-labelledby="peer-tab-grade"
          className="space-y-5"
        >
          <div className="space-y-4">
            {isLoadingReviews ? (
              <div className="p-8 rounded-2xl border border-border/80 bg-card text-center space-y-3">
                <Loader2 className="size-6 animate-spin text-primary mx-auto" aria-hidden="true" />
                <p className="text-xs text-muted-foreground font-medium">
                  Đang tải bài làm của bạn học để bạn chấm…
                </p>
              </div>
            ) : peerItems.length === 0 && dutyStatus === "COMPLETED" ? (
              <div className="p-8 rounded-2xl border border-border/80 bg-card text-center space-y-2">
                <CheckCircle2 className="size-8 text-success mx-auto" aria-hidden="true" />
                <h4 className="font-semibold text-sm text-foreground">
                  Đã hoàn tất chấm bài bạn học ({completedReviews}/{targetReviews} bài)
                </h4>
              </div>
            ) : peerItems.length === 0 && dutyStatus === "WAIVED_EMPTY_POOL" ? (
              <div className="p-8 rounded-2xl border border-border/80 bg-card text-center space-y-2">
                <CheckCircle2 className="size-8 text-success mx-auto" aria-hidden="true" />
                <p className="text-xs font-medium text-muted-foreground max-w-md mx-auto">
                  {statusData?.reviewDutyWaivedReason ||
                    "Hiện không còn bài làm nào khác để chấm. Bạn được miễn phần chấm bài bạn học."}
                </p>
              </div>
            ) : peerItems.length === 0 ? (
              <div className="p-8 rounded-2xl border border-dashed border-border bg-card text-center space-y-3">
                <Users className="size-8 text-muted-foreground mx-auto" aria-hidden="true" />
                <h4 className="font-semibold text-sm text-foreground">
                  Hiện chưa có bài làm mới để chấm
                </h4>
                <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                  Chưa có thêm bài nộp mới nào của bạn học khác. Khi có bài mới, hệ thống sẽ hiển
                  thị tại đây để bạn chấm.
                </p>
                <Button
                  type="button"
                  variant="outlined"
                  size="xs"
                  onClick={() => void fetchReviews()}
                >
                  Tải lại danh sách
                </Button>
              </div>
            ) : (
              peerItems.map((peer, pIdx) => (
                <section
                  key={peer.reviewId}
                  className="p-5 rounded-2xl border border-border/80 bg-card space-y-5"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <h4 className="font-semibold text-sm text-foreground flex items-center gap-2">
                      <span className="size-2 rounded-full bg-primary shrink-0" />
                      <span>Bài nộp của Bạn học #{pIdx + 1} (Ẩn danh)</span>
                    </h4>
                    {getSafeExternalUrl(peer.submissionUrl) ? (
                      <a
                        href={getSafeExternalUrl(peer.submissionUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                      >
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                        <span>Mở liên kết bài làm</span>
                      </a>
                    ) : peer.submissionUrl ? (
                      <span className="text-xs font-mono text-destructive">
                        Liên kết không an toàn
                      </span>
                    ) : null}
                  </div>

                  {peer.textContent && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                        <FileText className="size-3.5" aria-hidden="true" />
                        <span>Nội dung bài tự luận</span>
                      </div>
                      <p className="text-xs text-foreground bg-surface-container-low p-3.5 rounded-xl whitespace-pre-wrap leading-relaxed">
                        {peer.textContent}
                      </p>
                    </div>
                  )}

                  {/* Rubric Criteria Controls */}
                  <div className="space-y-2.5">
                    <h5 className="text-xs font-semibold text-muted-foreground">
                      Chấm điểm theo từng tiêu chí
                    </h5>
                    <div className="rounded-xl border border-border/70 divide-y divide-border/60 bg-surface-container-lowest">
                      {peer.rubricCriteria.map((crit, cIdx) => (
                        <div key={crit.criteriaId} className="p-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-4 text-xs">
                            <span className="font-semibold text-foreground">{crit.title}</span>
                            <span className="font-mono font-semibold tabular-nums text-primary shrink-0">
                              {crit.scoreGiven} / {crit.maxScore} điểm
                            </span>
                          </div>

                          {crit.description && (
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {crit.description}
                            </p>
                          )}

                          <Slider
                            min={0}
                            max={crit.maxScore}
                            step={0.5}
                            value={[crit.scoreGiven]}
                            onValueChange={(val) => {
                              const num = Array.isArray(val) ? (val[0] ?? 0) : Number(val);
                              handleScoreChange(pIdx, cIdx, num);
                            }}
                            aria-label={`Điểm cho tiêu chí ${crit.title}`}
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Unified Overall Feedback Box (mirrors instructor grading modal) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label
                        htmlFor={`peer-feedback-${peer.reviewId}`}
                        className="text-xs font-semibold text-foreground flex items-center gap-1.5"
                      >
                        <MessageSquare className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Nhận xét tổng hợp cho bài làm</span>
                      </label>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {peer.feedback.trim().length} / {MIN_PEER_REVIEW_FEEDBACK_LENGTH} ký tự tối
                        thiểu
                      </span>
                    </div>
                    <Textarea
                      id={`peer-feedback-${peer.reviewId}`}
                      rows={3}
                      placeholder="Nêu ưu điểm nổi bật và gợi ý cụ thể giúp bạn học cải thiện bài làm…"
                      value={peer.feedback}
                      onChange={(e) => handleFeedbackChange(pIdx, e.target.value)}
                    />
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      type="button"
                      onClick={() => handleSubmitPeerGrade(pIdx)}
                      disabled={isSubmittingGrade[pIdx]}
                      size="sm"
                    >
                      {isSubmittingGrade[pIdx]
                        ? "Đang gửi điểm…"
                        : `Nộp điểm cho bài làm #${pIdx + 1}`}
                    </Button>
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      )}

      {/* ═══ Tab 3: Grade Appeal ═══ */}
      {activeTab === "appeal" && (
        <div
          id="peer-tabpanel-appeal"
          role="tabpanel"
          aria-labelledby="peer-tab-appeal"
          className="space-y-5"
        >
          {statusData?.appealStatus ? (
            (() => {
              const appealInfo = getAppealStatusInfo(statusData.appealStatus);
              return (
                <section className="p-5 rounded-2xl bg-card border border-border/80 space-y-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    {appealInfo.isResolved ? (
                      <CheckCircle2 className="size-4 text-success shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="size-4 text-warning-text shrink-0" aria-hidden="true" />
                    )}
                    <span className="text-sm font-semibold text-foreground">
                      Trạng thái đơn phúc khảo
                    </span>
                    <Badge variant={appealInfo.variant} size="sm">
                      {appealInfo.label}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {appealInfo.description}
                  </p>
                  {appealInfo.isResolved && statusData.staffFeedback && (
                    <div className="px-4 py-3 rounded-e-xl bg-surface-container-low border-s-2 border-s-primary space-y-1">
                      <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <MessageSquare className="size-3.5 text-primary" aria-hidden="true" />
                        <span>Nhận xét từ giảng viên / trợ giảng</span>
                      </div>
                      <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                        {statusData.staffFeedback}
                      </p>
                    </div>
                  )}
                </section>
              );
            })()
          ) : scoreLockedByDuty ? (
            <section className="p-5 rounded-2xl bg-card border border-border/80">
              <p className="text-xs text-muted-foreground">
                Vui lòng hoàn thành chấm bài bạn học ở mục 2 để xem điểm trước khi gửi yêu cầu phúc
                khảo.
              </p>
            </section>
          ) : statusData?.isGraded && !statusData.canAppeal ? (
            <section className="p-5 rounded-2xl bg-card border border-border/80">
              <p className="text-xs text-muted-foreground">
                Đã quá thời hạn {MAX_APPEAL_WINDOW_DAYS} ngày gửi đơn phúc khảo kể từ khi điểm được
                công bố.
              </p>
            </section>
          ) : statusData?.isGraded ? (
            <section className="p-5 rounded-2xl bg-card border border-border/80 space-y-4">
              <Textarea
                label="Lý do và căn cứ phúc khảo / khiếu nại"
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                rows={4}
                placeholder="Giải thích rõ các điểm số chưa hợp lý để giảng viên / trợ giảng xem xét…"
              />

              <Button
                type="button"
                onClick={handleSubmitAppeal}
                disabled={!appealReason.trim() || isSubmittingAppeal || !statusData.canAppeal}
                size="sm"
              >
                {isSubmittingAppeal ? "Đang gửi phúc khảo…" : "Gửi yêu cầu phúc khảo"}
              </Button>
            </section>
          ) : (
            <section className="p-5 rounded-2xl bg-card border border-border/80">
              <p className="text-xs text-muted-foreground">
                Bạn chỉ có thể gửi đơn phúc khảo sau khi bài nộp đã có điểm chính thức.
              </p>
            </section>
          )}
        </div>
      )}

      {/* Confirm Resubmission Dialog */}
      <AlertDialog open={isResubmitConfirmOpen} onOpenChange={setIsResubmitConfirmOpen}>
        <AlertDialog.Content>
          <AlertDialog.Header>
            <AlertDialog.Title>
              Xác nhận nộp lại bài tập (Lần {attemptNumber + 1}/{maxAttempts})?
            </AlertDialog.Title>
            <AlertDialog.Description>
              Lượt nộp mới sẽ bắt đầu lại quy trình chấm điểm và dùng 1 lượt nộp lại (sau lần này
              bạn còn {Math.max(0, maxAttempts - attemptNumber - 1)} lượt nộp lại). Điểm cao nhất đã
              công bố trước đó vẫn được bảo lưu.
            </AlertDialog.Description>
          </AlertDialog.Header>
          <AlertDialog.Footer>
            <Button
              type="button"
              variant="text"
              onClick={() => setIsResubmitConfirmOpen(false)}
              disabled={isSubmitting}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="filled"
              onClick={() => void executeSubmitAssignment()}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Đang nộp…" : "Xác nhận nộp lại"}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Content>
      </AlertDialog>

      {/* Report Peer Review Dialog */}
      <Dialog
        open={Boolean(reportingReview)}
        onOpenChange={(open) => {
          if (!open) {
            setReportingReview(null);
            setReportReason("");
          }
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Flag className="size-5 text-destructive" aria-hidden="true" />} />
            <Dialog.Title>
              Báo cáo lượt chấm chéo ({reportingReview?.feedbackLabel || "Bạn học"})
            </Dialog.Title>
            <Dialog.Description>
              Nếu bạn phát hiện nhận xét spam, thiếu khách quan hoặc cố tình chấm điểm sai lệch, hãy
              gửi báo cáo để trợ giảng / giảng viên rà soát lại.
            </Dialog.Description>
          </Dialog.Header>
          <div className="py-2">
            <Textarea
              label="Lý do báo cáo *"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={4}
              placeholder={`Mô tả cụ thể dấu hiệu chấm sai hoặc không khách quan (tối thiểu ${MIN_PEER_REVIEW_FEEDBACK_LENGTH} ký tự)…`}
            />
          </div>
          <Dialog.Footer>
            <Button
              type="button"
              variant="text"
              onClick={() => {
                setReportingReview(null);
                setReportReason("");
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleSubmitPeerReport}
              disabled={
                isSubmittingReport || reportReason.trim().length < MIN_PEER_REVIEW_FEEDBACK_LENGTH
              }
            >
              {isSubmittingReport ? "Đang gửi báo cáo…" : "Gửi báo cáo"}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </div>
  );
}
