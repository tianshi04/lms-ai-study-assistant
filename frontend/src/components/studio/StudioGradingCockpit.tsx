"use client";

import { usePageAction } from "@/lib/ai_page_actions";
import { setStudioActiveContext } from "@/lib/studio_ai_context_store";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Lock,
  UserCheck,
  Cpu,
  ShieldCheck,
  ArrowRight,
  Eye,
  RotateCcw,
  Users,
  BookOpen,
  ClipboardCheck,
  X,
} from "lucide-react";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Table } from "@/components/ui/Table";
import { Progress } from "@/components/ui/Progress";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/components/providers/AuthProvider";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { cn } from "@/lib/utils";
import {
  useGradingQueueQuery,
  useAllGradingQueueQueries,
  useClaimGradingTaskMutation,
  useInstructorCoursesQuery,
} from "@/lib/query_hooks";
import {
  GradingProvenance,
  GradingQueueStatus,
  type GradingQueueItem,
} from "@/gen/assessment/v1/assessment_pb";
import { EvaluationModal } from "./EvaluationModal";

interface StudioGradingCockpitProps {
  /** Khi truyền courseId: khóa cố định theo 1 khóa học (tab trong khóa). Khi bỏ trống: tổng hợp tất cả khóa giảng dạy (Sidebar). */
  courseId?: string;
}

type CockpitTab = GradingQueueStatus | "OUTLIER";

export function StudioGradingCockpit({ courseId }: StudioGradingCockpitProps) {
  const isCourseScoped = Boolean(courseId);
  const isInvalidCourse =
    isCourseScoped && (courseId === "undefined" || courseId === "null" || !courseId?.trim());

  const router = useRouter();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { toast } = useToast();
  const { isAuthenticated, userId: currentUserId } = useAuth();
  const searchParams = useSearchParams();
  const urlSubmissionId = searchParams.get("submissionId");
  const urlCourseId = searchParams.get("courseId") || "";

  const [activeTab, setActiveTab] = useState<CockpitTab>(GradingQueueStatus.ALL);
  const [selectedCourseFilter, setSelectedCourseFilter] = useState<string>(
    () => urlCourseId || "ALL",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(null);
  const [isEvaluationModalOpen, setIsEvaluationModalOpen] = useState(false);
  const [evaluationModalMode, setEvaluationModalMode] = useState<"view" | "grade">("grade");
  const [currentTimeMs, setCurrentTimeMs] = useState<number | null>(null);

  useEffect(() => {
    setCurrentTimeMs(Date.now());
    const timer = window.setInterval(() => setCurrentTimeMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isCourseScoped && !isAuthenticated) {
      router.replace("/auth/login?redirect=/studio/grading");
    }
  }, [isCourseScoped, isAuthenticated, router]);

  const claimTaskMutation = useClaimGradingTaskMutation();

  // Auto-open evaluation modal if submissionId was passed in URL query param (opens in safe view mode)
  useEffect(() => {
    if (urlSubmissionId && !selectedSubmissionId) {
      setSelectedSubmissionId(urlSubmissionId);
      setEvaluationModalMode("view");
      setIsEvaluationModalOpen(true);
    }
  }, [urlSubmissionId, selectedSubmissionId]);

  // 1. Course-scoped query (when inside /studio/courses/[courseId]/grading)
  const singleQueueQuery = useGradingQueueQuery(
    {
      courseId: isCourseScoped && !isInvalidCourse ? courseId : "",
      status: GradingQueueStatus.ALL,
      searchQuery: "",
    },
    {
      enabled: isCourseScoped && !isInvalidCourse,
    },
  );

  // 2. Global multi-course queries (when inside /studio/grading)
  const { data: instructorCourses = [], isLoading: loadingCourses } = useInstructorCoursesQuery(
    100,
    {
      enabled: !isCourseScoped && isAuthenticated,
    },
  );

  const courseTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of instructorCourses) {
      map.set(c.id, c.title);
    }
    return map;
  }, [instructorCourses]);

  const allQueueQueries = useAllGradingQueueQueries(instructorCourses, {
    enabled: !isCourseScoped && isAuthenticated && instructorCourses.length > 0,
  });

  const isLoading = isCourseScoped
    ? singleQueueQuery.isLoading
    : loadingCourses || (instructorCourses.length > 0 && allQueueQueries.some((q) => q.isLoading));

  const isError = isCourseScoped ? singleQueueQuery.isError : false;
  const error = isCourseScoped ? singleQueueQuery.error : null;

  const refetchAll = useCallback(async () => {
    if (isCourseScoped) {
      await singleQueueQuery.refetch();
    } else {
      await queryClient.invalidateQueries({ queryKey: ["gradingQueue"] });
    }
  }, [isCourseScoped, singleQueueQuery, queryClient]);

  // Raw items across either single course or all instructor courses
  const allRawItems = useMemo<GradingQueueItem[]>(() => {
    if (isCourseScoped) {
      return singleQueueQuery.data?.items || [];
    }
    const merged: GradingQueueItem[] = [];
    for (const q of allQueueQueries) {
      if (q.data?.items) {
        for (const item of q.data.items) {
          merged.push(item);
        }
      }
    }
    return merged;
  }, [isCourseScoped, singleQueueQuery.data?.items, allQueueQueries]);

  // Pending counts per course for the Global Course Filter Dropdown
  const pendingCountByCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of allRawItems) {
      if (item.status !== GradingQueueStatus.GRADED) {
        counts.set(item.courseId, (counts.get(item.courseId) || 0) + 1);
      }
    }
    return counts;
  }, [allRawItems]);

  // Items scoped by the global course filter dropdown (when not course-scoped)
  const scopedItems = useMemo(() => {
    if (isCourseScoped || selectedCourseFilter === "ALL") {
      return allRawItems;
    }
    return allRawItems.filter((item) => item.courseId === selectedCourseFilter);
  }, [isCourseScoped, selectedCourseFilter, allRawItems]);

  const isSubmissionOverdue = useCallback(
    (item: GradingQueueItem) => {
      if (item.essayGradingMode === "INSTRUCTOR_ONLY") return false;
      if (item.status === GradingQueueStatus.GRADED) return false;
      if (item.isAppeal) return false;
      if (item.isOutlier) return false;
      if (item.lockedByUserId) return false;
      if (!item.submittedAt || !currentTimeMs) return false;
      const coldHours = item.coldStartHours > 0 ? item.coldStartHours : 48;
      const reqPeers = item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3;
      const isPastThreshold =
        currentTimeMs - new Date(item.submittedAt).getTime() > coldHours * 3600 * 1000;
      return isPastThreshold && !item.staffScore && item.peerReviewsCount < reqPeers;
    },
    [currentTimeMs],
  );

  // Unified KPI counts derived from scopedItems (always accurate for both single & multi-course views)
  const counts = useMemo(() => {
    let pending = 0;
    let claimed = 0;
    let appealed = 0;
    let graded = 0;
    let overdue = 0;
    let outlier = 0;

    for (const item of scopedItems) {
      if (item.status === GradingQueueStatus.PENDING) pending++;
      else if (item.status === GradingQueueStatus.CLAIMED) claimed++;
      else if (item.status === GradingQueueStatus.APPEALED) appealed++;
      else if (item.status === GradingQueueStatus.GRADED) graded++;

      if (item.isOutlier && item.status !== GradingQueueStatus.GRADED) outlier++;
      if (isSubmissionOverdue(item)) overdue++;
    }

    return {
      total: scopedItems.length,
      pending,
      claimed,
      appealed,
      graded,
      overdue,
      outlier,
    };
  }, [scopedItems, isSubmissionOverdue]);

  const resolvedCourseTitle = isCourseScoped
    ? scopedItems[0]?.courseTitle || courseId || "Khóa học"
    : "Tất cả khóa học";

  useEffect(() => {
    setStudioActiveContext({
      pageType: "studio_grading",
      courseId: isCourseScoped ? courseId || "" : "all",
      courseTitle: resolvedCourseTitle,
      totalItems: counts.total,
      overdueCount: counts.overdue,
      outlierCount: counts.outlier,
    });
  }, [isCourseScoped, courseId, resolvedCourseTitle, counts.total, counts.overdue, counts.outlier]);

  useEffect(() => () => setStudioActiveContext(null), []);

  usePageAction({
    id: "switch-grading-tab",
    label: "Chuyển tab hàng đợi chấm bài (ALL / PENDING / CLAIMED / APPEALED / OUTLIER / GRADED)",
    policy: "auto",
    paramsHint: "ALL | PENDING | CLAIMED | APPEALED | OUTLIER | GRADED",
    run: (value) => {
      const next = (value || "").trim().toUpperCase();
      if (next === "ALL") {
        setActiveTab(GradingQueueStatus.ALL);
        return "Đã chuyển sang tab Tất cả bài nộp.";
      }
      if (next === "PENDING") {
        setActiveTab(GradingQueueStatus.PENDING);
        return "Đã chuyển sang tab Chờ chấm.";
      }
      if (next === "CLAIMED") {
        setActiveTab(GradingQueueStatus.CLAIMED);
        return "Đã chuyển sang tab Đang giữ chấm.";
      }
      if (next === "APPEALED") {
        setActiveTab(GradingQueueStatus.APPEALED);
        return "Đã chuyển sang tab Phúc khảo.";
      }
      if (next === "OUTLIER") {
        setActiveTab("OUTLIER");
        return "Đã chuyển sang tab Điểm lệch bất thường.";
      }
      if (next === "GRADED") {
        setActiveTab(GradingQueueStatus.GRADED);
        return "Đã chuyển sang tab Đã chấm.";
      }
      throw new Error("Tab chấm bài không hợp lệ.");
    },
  });

  usePageAction({
    id: "search-grading-submissions",
    label: "Tìm kiếm bài nộp trong hàng đợi chấm bài theo tên học viên hoặc tên bài tập",
    policy: "auto",
    paramsHint: "Tên học viên hoặc tên bài tập",
    run: (value) => {
      setSearchQuery(value ?? "");
      return value
        ? `Đã tìm kiếm bài nộp với từ khóa "${value}".`
        : "Đã xóa từ khóa tìm kiếm bài nộp.";
    },
  });

  usePageAction({
    id: "filter-grading-course",
    label: "Lọc hàng đợi chấm bài toàn cục theo khóa học (ALL hoặc tên/ID khóa học)",
    policy: "auto",
    enabled: !isCourseScoped && instructorCourses.length > 0,
    paramsHint: "ALL hoặc tên/ID khóa học",
    run: (value) => {
      const raw = (value ?? "").trim();
      if (!raw || raw.toUpperCase() === "ALL") {
        setSelectedCourseFilter("ALL");
        return "Đã hiển thị hàng đợi chấm bài của tất cả khóa học.";
      }
      const lower = raw.toLowerCase();
      const matched = instructorCourses.find(
        (c) => c.id.toLowerCase() === lower || c.title.toLowerCase().includes(lower),
      );
      if (!matched) {
        throw new Error(`Không tìm thấy khóa học khớp "${raw}".`);
      }
      setSelectedCourseFilter(matched.id);
      return `Đã lọc hàng đợi chấm bài theo khóa học "${matched.title}".`;
    },
  });

  const queueItems = useMemo(() => {
    let items = scopedItems;

    if (activeTab === GradingQueueStatus.PENDING) {
      items = items.filter((i) => i.status === GradingQueueStatus.PENDING);
    } else if (activeTab === GradingQueueStatus.CLAIMED) {
      items = items.filter((i) => i.status === GradingQueueStatus.CLAIMED);
    } else if (activeTab === GradingQueueStatus.APPEALED) {
      items = items.filter((i) => i.status === GradingQueueStatus.APPEALED);
    } else if (activeTab === GradingQueueStatus.GRADED) {
      items = items.filter((i) => i.status === GradingQueueStatus.GRADED);
    } else if (activeTab === "OUTLIER") {
      items = items.filter((i) => i.isOutlier && i.status !== GradingQueueStatus.GRADED);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      items = items.filter((i) => {
        const resolvedCourseTitle = (
          i.courseTitle ||
          courseTitleMap.get(i.courseId) ||
          ""
        ).toLowerCase();
        return (
          i.studentName.toLowerCase().includes(q) ||
          i.itemTitle.toLowerCase().includes(q) ||
          i.studentId.toLowerCase().includes(q) ||
          resolvedCourseTitle.includes(q)
        );
      });
    }

    return items;
  }, [activeTab, scopedItems, searchQuery, courseTitleMap]);

  const hasActiveFilters =
    activeTab !== GradingQueueStatus.ALL ||
    searchQuery.trim().length > 0 ||
    (!isCourseScoped && selectedCourseFilter !== "ALL");

  const handleResetFilters = () => {
    setActiveTab(GradingQueueStatus.ALL);
    setSearchQuery("");
    if (!isCourseScoped) {
      setSelectedCourseFilter("ALL");
    }
  };

  const renderStatusBadge = (item: GradingQueueItem, isOverdue: boolean) => {
    if (item.lockedByUserId) {
      return (
        <Badge
          variant={item.lockedByUserId === currentUserId ? "primary" : "muted"}
          size="sm"
          className="gap-1"
        >
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          {item.lockedByUserId === currentUserId
            ? "Đang giữ: Bạn"
            : item.lockedByName
              ? `Đang giữ: ${item.lockedByName}`
              : "Đang được chấm"}
        </Badge>
      );
    }
    if (item.isAppeal) {
      return (
        <Badge variant="tertiary" size="sm" className="gap-1">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
          Khiếu nại điểm
        </Badge>
      );
    }
    if (item.status === GradingQueueStatus.GRADED) {
      return (
        <Badge variant="success" size="sm" className="gap-1">
          <CheckCircle2 className="size-3.5 text-success shrink-0" aria-hidden="true" />
          Đã chấm
        </Badge>
      );
    }
    if (item.isOutlier) {
      return (
        <Badge variant="warning" size="sm" className="gap-1">
          <AlertTriangle className="size-3.5 text-warning-text shrink-0" aria-hidden="true" />
          Lệch điểm chuẩn
        </Badge>
      );
    }
    if (isOverdue) {
      const coldHours = item.coldStartHours > 0 ? item.coldStartHours : 48;
      return (
        <Badge variant="destructive" size="sm" className="gap-1">
          <Clock className="size-3.5 text-destructive shrink-0" aria-hidden="true" />
          Quá hạn {coldHours}h
        </Badge>
      );
    }
    if (item.essayGradingMode === "INSTRUCTOR_ONLY") {
      return (
        <Badge variant="secondary" size="sm">
          Chờ Giảng viên chấm
        </Badge>
      );
    }
    const reqPeers = item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3;
    if (item.peerReviewsCount < reqPeers) {
      return (
        <Badge variant="muted" size="sm" className="gap-1">
          <Users className="size-3.5 shrink-0" aria-hidden="true" />
          Đang chấm chéo
        </Badge>
      );
    }
    return (
      <Badge variant="outlined" size="sm">
        Chờ chấm
      </Badge>
    );
  };

  const renderGradeActionButton = (item: GradingQueueItem, isOverdue: boolean) => {
    if (item.lockedByUserId && item.lockedByUserId !== currentUserId) {
      return (
        <Button
          type="button"
          variant="outlined"
          size="xs"
          disabled
          className="w-36 shrink-0 justify-center"
          title={`Bài này đang được ${item.lockedByName || "giảng viên khác"} giữ để chấm`}
        >
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Đang khóa</span>
        </Button>
      );
    }

    if (item.lockedByUserId === currentUserId) {
      return (
        <Button
          type="button"
          variant="filled"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="w-36 shrink-0 justify-center"
        >
          <span>Tiếp tục chấm</span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      );
    }

    if (item.status === GradingQueueStatus.GRADED) {
      return (
        <Button
          type="button"
          variant="outlined"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="w-36 shrink-0 justify-center"
        >
          <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Chấm lại</span>
        </Button>
      );
    }

    if (item.isAppeal) {
      return (
        <Button
          type="button"
          variant="destructive"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="w-36 shrink-0 justify-center"
        >
          <span>Xử lý khiếu nại</span>
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      );
    }

    if (item.isOutlier) {
      return (
        <Button
          type="button"
          variant="tonal"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="w-36 shrink-0 justify-center"
        >
          <span>Xử lý lệch điểm</span>
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      );
    }

    if (isOverdue) {
      return (
        <Button
          type="button"
          variant="destructive"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="w-36 shrink-0 justify-center"
        >
          <span>Chấm quá hạn</span>
          <Clock className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      );
    }

    const reqPeers = item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3;
    if (item.essayGradingMode !== "INSTRUCTOR_ONLY" && item.peerReviewsCount < reqPeers) {
      return (
        <Button
          type="button"
          variant="tonal"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="w-36 shrink-0 justify-center"
        >
          <span>Chấm sớm</span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      );
    }

    return (
      <Button
        type="button"
        variant="filled"
        size="xs"
        onClick={() => handleGradeSubmission(item)}
        disabled={claimTaskMutation.isPending}
        className="w-36 shrink-0 justify-center"
      >
        <span>Tiếp nhận & Chấm</span>
        <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
      </Button>
    );
  };

  const getRowBorderClass = (item: GradingQueueItem, isOverdue: boolean) => {
    if (item.lockedByUserId) {
      return item.lockedByUserId === currentUserId
        ? "border-l-4 border-l-primary bg-primary/[0.04]"
        : "border-l-4 border-l-muted-foreground/30";
    }
    if (item.isAppeal) return "border-l-4 border-l-tertiary bg-tertiary/[0.04]";
    if (item.status === GradingQueueStatus.GRADED) return "border-l-4 border-l-success/30";
    if (item.isOutlier) return "border-l-4 border-l-warning bg-warning/[0.03]";
    if (isOverdue) return "border-l-4 border-l-destructive bg-destructive/[0.03]";
    return "border-l-4 border-l-transparent";
  };

  const resolveItemScore = (item: GradingQueueItem): number | null => {
    if (!item.gradeSource) return null;

    if (
      item.gradeSource === GradingProvenance.INSTRUCTOR ||
      item.gradeSource === GradingProvenance.TA
    ) {
      if (
        typeof item.staffScore === "number" &&
        !Number.isNaN(item.staffScore) &&
        item.staffScore >= 0
      ) {
        return item.staffScore;
      }
    }

    if (item.gradeSource === GradingProvenance.PEER) {
      const reqPeers = item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3;
      const isPeerGraded =
        (item.status === GradingQueueStatus.GRADED ||
          item.status === GradingQueueStatus.APPEALED ||
          item.status === GradingQueueStatus.CLAIMED) &&
        item.peerReviewsCount >= reqPeers;
      if (
        isPeerGraded &&
        typeof item.peerScore === "number" &&
        !Number.isNaN(item.peerScore) &&
        item.peerScore > 0
      ) {
        return item.peerScore;
      }
    }

    if (item.gradeSource === GradingProvenance.AUTO) {
      if (typeof item.staffScore === "number" && item.staffScore >= 0) {
        return item.staffScore;
      }
    }

    return null;
  };

  const renderProvenanceBadge = (
    provenance: GradingProvenance,
    score: number | null | undefined,
  ) => {
    if (score === null || score === undefined || Number.isNaN(score) || score < 0 || !provenance) {
      return <span className="text-xs text-muted-foreground italic">Chưa có điểm</span>;
    }
    switch (provenance) {
      case GradingProvenance.AUTO:
        return (
          <Badge variant="muted" size="sm" className="gap-1">
            <Cpu className="size-3.5" aria-hidden="true" />
            Tự động: {score.toFixed(1)}
          </Badge>
        );
      case GradingProvenance.PEER:
        return (
          <Badge variant="secondary" size="sm" className="gap-1">
            <UserCheck className="size-3.5" aria-hidden="true" />
            Đồng học: {score.toFixed(1)}
          </Badge>
        );
      case GradingProvenance.TA:
        return (
          <Badge variant="success" size="sm" className="gap-1">
            <CheckCircle2 className="size-3.5 text-success" aria-hidden="true" />
            Trợ giảng: {score.toFixed(1)}
          </Badge>
        );
      case GradingProvenance.INSTRUCTOR:
        return (
          <Badge variant="primary" size="sm" className="gap-1">
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            Giảng viên: {score.toFixed(1)}
          </Badge>
        );
      default:
        return (
          <Badge variant="outlined" size="sm" className="gap-1">
            Điểm: {score.toFixed(1)}
          </Badge>
        );
    }
  };

  const handleViewSubmission = (item: GradingQueueItem) => {
    setSelectedSubmissionId(item.submissionId);
    setEvaluationModalMode("view");
    setIsEvaluationModalOpen(true);
  };

  const handleGradeSubmission = async (item: GradingQueueItem) => {
    try {
      if (!item.lockedByUserId || item.lockedByUserId !== currentUserId) {
        await claimTaskMutation.mutateAsync({ submissionId: item.submissionId });
        await refetchAll();
      }
      setSelectedSubmissionId(item.submissionId);
      setEvaluationModalMode("grade");
      setIsEvaluationModalOpen(true);
    } catch {
      toast({
        title: "Không thể tiếp nhận bài nộp",
        description: "Bài nộp này có thể đang được nhân sự khác xử lý. Vui lòng thử lại sau.",
        type: "error",
      });
      void refetchAll();
    }
  };

  if (!isCourseScoped && !isAuthenticated) {
    return (
      <div className="min-h-[60vh] bg-background flex items-center justify-center">
        <Progress.Circular size="md" ariaLabel="Đang kiểm tra quyền truy cập" />
      </div>
    );
  }

  if (isInvalidCourse) {
    return (
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <EmptyState
          icon={<AlertTriangle className="size-6 text-warning-text" aria-hidden="true" />}
          title="Chưa chọn khóa học để chấm bài"
          description="Không tìm thấy thông tin khóa học hợp lệ trong đường dẫn. Vui lòng quay lại danh sách khóa học của bạn để tiếp tục."
          action={
            <Button variant="filled" size="sm" render={<Link href="/studio/courses" />}>
              Quay về danh sách khóa học
            </Button>
          }
        />
      </div>
    );
  }

  const filterChips: { id: CockpitTab; label: string; count: number }[] = [
    { id: GradingQueueStatus.ALL, label: "Tất cả", count: counts.total },
    { id: GradingQueueStatus.PENDING, label: "Chờ chấm", count: counts.pending },
    { id: GradingQueueStatus.CLAIMED, label: "Đang chấm", count: counts.claimed },
    { id: "OUTLIER", label: "Lệch điểm", count: counts.outlier },
    { id: GradingQueueStatus.APPEALED, label: "Khiếu nại", count: counts.appealed },
    { id: GradingQueueStatus.GRADED, label: "Đã chấm", count: counts.graded },
  ];

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Compact Studio Header + 6 KPI Summary Pills */}
        <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-foreground tracking-tight">
                {isCourseScoped ? "Chấm bài & Phúc khảo" : "Trung tâm Chấm bài & Phúc khảo"}
              </h1>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {isCourseScoped
                ? "Tiếp nhận bài tự luận cần chấm, xử lý đơn khiếu nại phúc khảo hoặc bài có độ lệch điểm chuẩn."
                : "Hàng chờ chấm bài tập trung cho tất cả các khóa học bạn giảng dạy hoặc hỗ trợ trợ giảng."}
            </p>
          </div>

          {/* Separated Static Summary Metrics vs Interactive Queue Shortcuts */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 w-full lg:w-auto shrink-0">
            {/* Group 1: Read-only overview stats (semantic <dl>, borderless typographic pairs) */}
            <dl className="flex items-center gap-4 px-1">
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Tổng bài</dt>
                <dd className="text-lg font-bold text-foreground tabular-nums leading-tight">
                  {counts.total}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Đã chấm</dt>
                <dd
                  className={cn(
                    "text-lg font-bold tabular-nums leading-tight",
                    counts.graded > 0 ? "text-success" : "text-muted-foreground",
                  )}
                >
                  {counts.graded}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Quá hạn</dt>
                <dd
                  className={cn(
                    "text-lg font-bold tabular-nums leading-tight",
                    counts.overdue > 0 ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {counts.overdue}
                </dd>
              </div>
            </dl>

            <div className="hidden sm:block h-8 w-px bg-border/80 shrink-0" aria-hidden="true" />

            {/* Group 2: Interactive queue filter shortcuts (calm neutral surface + subtle status dot) */}
            <div className="grid grid-cols-3 gap-2 w-full sm:w-auto">
              {(
                [
                  {
                    id: GradingQueueStatus.PENDING as CockpitTab,
                    label: "Chờ chấm",
                    count: counts.pending,
                    dotClass: "bg-primary",
                    activeCountClass: "text-primary",
                  },
                  {
                    id: "OUTLIER" as CockpitTab,
                    label: "Lệch điểm",
                    count: counts.outlier,
                    dotClass: "bg-warning",
                    activeCountClass: "text-warning-text",
                  },
                  {
                    id: GradingQueueStatus.APPEALED as CockpitTab,
                    label: "Khiếu nại",
                    count: counts.appealed,
                    dotClass: "bg-tertiary",
                    activeCountClass: "text-tertiary",
                  },
                ] as const
              ).map((item) => {
                const isSelected = activeTab === item.id;
                return (
                  <ButtonPrimitive
                    key={String(item.id)}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setActiveTab(item.id)}
                    className={cn(
                      "inline-flex flex-col items-center justify-center gap-0.5 px-3 py-2 rounded-xl border transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                      isSelected
                        ? "bg-primary/8 border-primary/40 text-foreground"
                        : "bg-surface-container-low/60 border-border/70 hover:bg-muted/60 hover:border-border text-foreground",
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={cn(
                          "size-1.5 rounded-full shrink-0",
                          item.dotClass,
                          item.count === 0 && !isSelected && "opacity-40",
                        )}
                        aria-hidden="true"
                      />
                      <span
                        className={cn(
                          "text-base font-bold tabular-nums leading-tight",
                          item.count > 0 ? item.activeCountClass : "text-muted-foreground",
                        )}
                      >
                        {item.count}
                      </span>
                    </span>
                    <span className="text-xs font-medium text-muted-foreground">{item.label}</span>
                  </ButtonPrimitive>
                );
              })}
            </div>
          </div>
        </div>

        {/* Unified Toolbar: Status Filter Chips + Global Course Filter + Search */}
        <div className="bg-card p-3.5 rounded-2xl border border-border shadow-sm space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Status Filter Chips (Base UI primitive) */}
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
              {filterChips.map((chip) => (
                <Chip
                  key={String(chip.id)}
                  variant="filter"
                  selected={activeTab === chip.id}
                  onClick={() => setActiveTab(chip.id)}
                  className="shrink-0"
                >
                  {chip.label} ({chip.count})
                </Chip>
              ))}
            </div>

            {/* Course Filter (Global Mode only) + Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 flex-1 min-w-0">
              {!isCourseScoped && (
                <Select
                  value={selectedCourseFilter}
                  onValueChange={(val) => {
                    if (val) setSelectedCourseFilter(String(val));
                  }}
                >
                  <Select.Trigger
                    aria-label="Lọc bài nộp theo khóa học"
                    className="w-full sm:w-56 h-10 shrink-0"
                  >
                    <Select.Value placeholder="Tất cả khóa học">
                      {selectedCourseFilter === "ALL"
                        ? `Tất cả khóa học (${instructorCourses.length})`
                        : courseTitleMap.get(selectedCourseFilter) || "Khóa học đã chọn"}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="ALL">
                      Tất cả khóa học ({instructorCourses.length})
                    </Select.Item>
                    {instructorCourses.map((course) => {
                      const pendingCount = pendingCountByCourse.get(course.id) || 0;
                      return (
                        <Select.Item key={course.id} value={course.id}>
                          {course.title}
                          {pendingCount > 0 ? ` (${pendingCount} chờ)` : ""}
                        </Select.Item>
                      );
                    })}
                  </Select.Content>
                </Select>
              )}

              <div className="w-full sm:flex-1 sm:min-w-40 sm:max-w-60">
                <Input
                  type="text"
                  placeholder={
                    isCourseScoped
                      ? "Tìm theo học viên, bài tập…"
                      : "Tìm học viên, bài tập, khóa học…"
                  }
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  startAdornment={<Search className="size-4" aria-hidden="true" />}
                />
              </div>

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="text"
                  size="sm"
                  onClick={handleResetFilters}
                  className="gap-1 shrink-0"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <span>Xóa lọc</span>
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Main Grading Queue List */}
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
          {isLoading ? (
            <div className="p-16 flex flex-col items-center justify-center gap-3">
              <Progress.Circular size="md" ariaLabel="Đang tải danh sách bài nộp trong hàng chờ" />
              <p className="text-sm font-medium text-muted-foreground">
                Đang tải danh sách bài nộp trong hàng chờ…
              </p>
            </div>
          ) : isError ? (
            <div className="p-8">
              <ErrorState
                title={
                  error?.message?.includes("quyền") ||
                  error?.message?.includes("permission") ||
                  error?.message?.includes("PERMISSION_DENIED")
                    ? "Không có quyền truy cập khóa học này"
                    : "Không thể tải dữ liệu hàng chờ chấm bài"
                }
                description={
                  error?.message?.includes("quyền") ||
                  error?.message?.includes("permission") ||
                  error?.message?.includes("PERMISSION_DENIED")
                    ? "Bạn không phải là giảng viên hoặc trợ giảng phụ trách khóa học này."
                    : error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ chấm bài."
                }
                onRetry={() => void refetchAll()}
              />
            </div>
          ) : queueItems.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<CheckCircle2 className="size-6 text-success" aria-hidden="true" />}
                title="Hàng chờ chấm bài sạch sẽ!"
                description={
                  hasActiveFilters
                    ? "Không có bài nộp nào khớp với bộ lọc hiện tại."
                    : "Không có bài nộp nào đang chờ xử lý. Tất cả bài làm của học viên đã được chấm và công bố kết quả."
                }
              />
            </div>
          ) : isMobile ? (
            <div className="divide-y divide-border/60">
              {queueItems.map((item) => {
                const isItemOverdue = isSubmissionOverdue(item);
                const resolvedCourseTitle =
                  item.courseTitle || courseTitleMap.get(item.courseId) || item.courseId;

                return (
                  <div
                    key={item.submissionId}
                    className={cn("p-4 space-y-3", getRowBorderClass(item, isItemOverdue))}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          name={item.studentName}
                          src={item.studentAvatarUrl}
                          size="sm"
                          className="shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="font-bold text-foreground text-sm block truncate">
                            {item.studentName}
                          </span>
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Clock className="size-3 shrink-0" aria-hidden="true" />
                            {item.submittedAt
                              ? new Date(item.submittedAt).toLocaleDateString("vi-VN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                  day: "2-digit",
                                  month: "2-digit",
                                })
                              : "--"}
                          </span>
                        </div>
                      </div>
                      <div className="shrink-0">
                        {renderProvenanceBadge(item.gradeSource, resolveItemScore(item))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="font-bold text-foreground text-sm leading-snug break-words">
                        {item.itemTitle}
                      </div>
                      {!isCourseScoped && item.courseId && (
                        <Link
                          href={`/studio/courses/${item.courseId}/grading`}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                        >
                          <BookOpen className="size-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{resolvedCourseTitle}</span>
                        </Link>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {renderStatusBadge(item, isItemOverdue)}
                      <span className="text-xs text-muted-foreground font-medium flex items-center gap-1">
                        <Users
                          className="size-3 text-muted-foreground shrink-0"
                          aria-hidden="true"
                        />
                        {item.essayGradingMode === "INSTRUCTOR_ONLY"
                          ? "Chỉ Giảng viên chấm"
                          : `Chấm chéo: ${item.peerReviewsCount}/${
                              item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3
                            } bạn học`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outlined"
                        size="xs"
                        onClick={() => handleViewSubmission(item)}
                      >
                        <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>Xem bài</span>
                      </Button>
                      {renderGradeActionButton(item, isItemOverdue)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Table borderless>
              <Table.Header>
                <Table.Row>
                  <Table.Head className="w-55 min-w-50">Học viên &amp; Thời gian</Table.Head>
                  <Table.Head className="min-w-70">
                    {isCourseScoped ? "Bài tập" : "Bài tập & Khóa học"}
                  </Table.Head>
                  <Table.Head className="w-52.5 min-w-50">Trạng thái &amp; Cảnh báo</Table.Head>
                  <Table.Head className="w-37.5 min-w-35">Điểm hiện tại</Table.Head>
                  <Table.Head className="w-65 min-w-65">
                    <span className="block text-right">Thao tác</span>
                  </Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {queueItems.map((item) => {
                  const isItemOverdue = isSubmissionOverdue(item);
                  const resolvedCourseTitle =
                    item.courseTitle || courseTitleMap.get(item.courseId) || item.courseId;

                  return (
                    <Table.Row key={item.submissionId}>
                      {/* Student info */}
                      <Table.Cell>
                        <div
                          className={cn(
                            "flex items-center gap-3 pl-2.5 -ml-2.5 whitespace-nowrap",
                            getRowBorderClass(item, isItemOverdue),
                          )}
                        >
                          <Avatar
                            name={item.studentName}
                            src={item.studentAvatarUrl}
                            size="sm"
                            className="shrink-0"
                          />
                          <div className="min-w-0">
                            <span className="font-bold text-foreground text-sm block">
                              {item.studentName}
                            </span>
                            <span className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                              <Clock className="size-3 shrink-0" aria-hidden="true" />
                              {item.submittedAt
                                ? new Date(item.submittedAt).toLocaleDateString("vi-VN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    day: "2-digit",
                                    month: "2-digit",
                                  })
                                : "--"}
                            </span>
                          </div>
                        </div>
                      </Table.Cell>

                      {/* Item Title (+ Course Badge in Global Mode) */}
                      <Table.Cell className="min-w-70">
                        <div className="whitespace-normal">
                          <span
                            className="font-bold text-foreground text-sm leading-snug block break-words"
                            title={item.itemTitle}
                          >
                            {item.itemTitle}
                          </span>
                          {!isCourseScoped && item.courseId && (
                            <Link
                              href={`/studio/courses/${item.courseId}/grading`}
                              className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-surface-container text-xs font-semibold text-primary hover:bg-primary/10 transition-colors max-w-full"
                              title={`Mở không gian chấm bài của khóa: ${resolvedCourseTitle}`}
                            >
                              <BookOpen className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{resolvedCourseTitle}</span>
                            </Link>
                          )}
                        </div>
                      </Table.Cell>

                      {/* Badges / Warnings */}
                      <Table.Cell>
                        <div className="flex flex-col items-start gap-1 whitespace-nowrap">
                          <div>{renderStatusBadge(item, isItemOverdue)}</div>
                          <span className="text-xs text-muted-foreground font-medium flex items-center gap-1">
                            <Users
                              className="size-3 text-muted-foreground shrink-0"
                              aria-hidden="true"
                            />
                            {item.essayGradingMode === "INSTRUCTOR_ONLY"
                              ? "Chỉ Giảng viên chấm"
                              : `Chấm chéo: ${item.peerReviewsCount}/${
                                  item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3
                                } bạn học`}
                          </span>
                        </div>
                      </Table.Cell>

                      {/* Current Score / Provenance */}
                      <Table.Cell>
                        <div className="whitespace-nowrap">
                          {renderProvenanceBadge(item.gradeSource, resolveItemScore(item))}
                        </div>
                      </Table.Cell>

                      {/* Actions */}
                      <Table.Cell className="w-65 min-w-65">
                        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                          <Button
                            type="button"
                            variant="outlined"
                            size="xs"
                            onClick={() => handleViewSubmission(item)}
                            className="w-22.5 shrink-0 justify-center"
                            title="Xem chi tiết bài nộp và tiến độ chấm (không khóa giữ bài)"
                          >
                            <Eye className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Xem bài</span>
                          </Button>

                          {renderGradeActionButton(item, isItemOverdue)}
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
          )}
        </div>
      </main>

      {/* Pedagogical Workbench Dual-Pane Modal */}
      {selectedSubmissionId && (
        <EvaluationModal
          isOpen={isEvaluationModalOpen}
          submissionId={selectedSubmissionId}
          initialMode={evaluationModalMode}
          onClose={() => {
            setIsEvaluationModalOpen(false);
            setSelectedSubmissionId(null);
            void refetchAll();
          }}
          onGradedSuccessfully={() => {
            void refetchAll();
          }}
          onTaskClaimed={() => {
            void refetchAll();
          }}
          onTaskReleased={() => {
            void refetchAll();
          }}
        />
      )}
    </div>
  );
}
