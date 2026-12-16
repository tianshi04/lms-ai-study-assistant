"use client";

import { usePageAction } from "@/lib/ai_page_actions";
import { setStudioActiveContext } from "@/lib/studio_ai_context_store";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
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
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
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
import { mapConnectError } from "@/lib/connect_error_mapper";
import {
  useGradingQueueQuery,
  useMyGradingQueueQuery,
  useClaimGradingTaskMutation,
  useInstructorCoursesQuery,
} from "@/lib/query_hooks";
import {
  GradingProvenance,
  GradingQueueStatus,
  type GradingQueueItem,
} from "@/gen/assessment/v1/assessment_pb";

const EvaluationModal = dynamic(() => import("./EvaluationModal").then((m) => m.EvaluationModal), {
  ssr: false,
});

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

  // 2. Global multi-course query (single RPC in parallel with course list for filter dropdown)
  const { data: instructorCourses = [] } = useInstructorCoursesQuery(100, {
    enabled: !isCourseScoped && isAuthenticated,
  });

  const courseTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of instructorCourses) {
      map.set(c.id, c.title);
    }
    return map;
  }, [instructorCourses]);

  const myQueueQuery = useMyGradingQueueQuery(
    {
      status: GradingQueueStatus.ALL,
      pageSize: 200,
    },
    {
      enabled: !isCourseScoped && isAuthenticated,
    },
  );

  const isLoading = isCourseScoped ? singleQueueQuery.isLoading : myQueueQuery.isLoading;

  const isError = isCourseScoped ? singleQueueQuery.isError : myQueueQuery.isError;
  const error = isCourseScoped ? singleQueueQuery.error : (myQueueQuery.error ?? null);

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
    return myQueueQuery.data?.items || [];
  }, [isCourseScoped, singleQueueQuery.data?.items, myQueueQuery.data?.items]);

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

  // Unified KPI counts derived from scopedItems (preferring server-aggregated totals when unfiltered)
  const activeQueueMeta = isCourseScoped ? singleQueueQuery.data : myQueueQuery.data;
  const isQueueTruncated = Boolean(activeQueueMeta?.nextPageToken);
  const useServerTotals =
    Boolean(activeQueueMeta) && (isCourseScoped || selectedCourseFilter === "ALL");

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
      total: useServerTotals && activeQueueMeta ? activeQueueMeta.totalCount : scopedItems.length,
      pending: useServerTotals && activeQueueMeta ? activeQueueMeta.pendingCount : pending,
      claimed: useServerTotals && activeQueueMeta ? activeQueueMeta.claimedCount : claimed,
      appealed: useServerTotals && activeQueueMeta ? activeQueueMeta.appealedCount : appealed,
      graded: useServerTotals && activeQueueMeta ? activeQueueMeta.gradedCount : graded,
      overdue,
      outlier,
    };
  }, [scopedItems, isSubmissionOverdue, useServerTotals, activeQueueMeta]);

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
          variant={item.lockedByUserId === currentUserId ? "secondary" : "muted"}
          size="sm"
          className="gap-1"
        >
          <Lock
            className={cn(
              "size-3 shrink-0",
              item.lockedByUserId === currentUserId && "text-primary",
            )}
            aria-hidden="true"
          />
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
          className="shrink-0"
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
          className="shrink-0"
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
          className="shrink-0"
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
          variant="filled"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="shrink-0"
        >
          <span>Xử lý khiếu nại</span>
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
          className="shrink-0"
        >
          <span>Xử lý lệch điểm</span>
        </Button>
      );
    }

    if (isOverdue) {
      return (
        <Button
          type="button"
          variant="filled"
          size="xs"
          onClick={() => handleGradeSubmission(item)}
          disabled={claimTaskMutation.isPending}
          className="shrink-0"
        >
          <span>Chấm quá hạn</span>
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
          className="shrink-0"
        >
          <span>Chấm sớm</span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      );
    }

    return (
      <Button
        type="button"
        variant="tonal"
        size="xs"
        onClick={() => handleGradeSubmission(item)}
        disabled={claimTaskMutation.isPending}
        className="shrink-0"
      >
        <span>Tiếp nhận &amp; chấm</span>
        <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
      </Button>
    );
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
        item.peerScore >= 0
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
      return <span className="text-xs text-muted-foreground">—</span>;
    }

    let sourceLabel = "Đã chấm";
    let SourceIcon = CheckCircle2;
    if (provenance === GradingProvenance.AUTO) {
      sourceLabel = "Tự động";
      SourceIcon = Cpu;
    } else if (provenance === GradingProvenance.PEER) {
      sourceLabel = "Đồng học";
      SourceIcon = UserCheck;
    } else if (provenance === GradingProvenance.TA) {
      sourceLabel = "Trợ giảng";
      SourceIcon = CheckCircle2;
    } else if (provenance === GradingProvenance.INSTRUCTOR) {
      sourceLabel = "Giảng viên";
      SourceIcon = ShieldCheck;
    }

    return (
      <div className="space-y-0.5">
        <p className="text-sm font-semibold text-foreground tabular-nums leading-tight">
          {score.toFixed(1)}
        </p>
        <p className="text-xs text-muted-foreground flex items-center gap-1 leading-tight">
          <SourceIcon className="size-3 shrink-0" aria-hidden="true" />
          <span>{sourceLabel}</span>
        </p>
      </div>
    );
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
      }
      setSelectedSubmissionId(item.submissionId);
      setEvaluationModalMode("grade");
      setIsEvaluationModalOpen(true);
    } catch (err) {
      toast({
        title: "Không thể tiếp nhận bài nộp",
        description: mapConnectError(
          err,
          "Bài nộp này có thể đang được nhân sự khác xử lý. Vui lòng thử lại sau.",
        ),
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
        {/* Compact Studio Header + Unified Hairline KPI Strip */}
        <header className="bg-card rounded-2xl px-5 py-4 border border-border/80 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-bold text-foreground tracking-tight">
                {isCourseScoped ? "Chấm bài & phúc khảo" : "Trung tâm chấm bài & phúc khảo"}
              </h1>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {isCourseScoped
                ? "Tiếp nhận bài tự luận cần chấm, xử lý đơn khiếu nại phúc khảo hoặc bài có độ lệch điểm chuẩn."
                : "Hàng chờ chấm bài tập trung cho tất cả các khóa học bạn giảng dạy hoặc hỗ trợ trợ giảng."}
            </p>
          </div>

          {/* Single-style hairline KPI strip (no card-in-card duplication with filter chips) */}
          <dl className="grid grid-cols-3 sm:grid-cols-6 gap-y-3 sm:gap-y-0 sm:divide-x divide-border/70 w-full xl:w-auto shrink-0">
            <div className="px-3 sm:px-3.5 sm:first:ps-0 sm:last:pe-0 flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground whitespace-nowrap">Tổng bài</dt>
              <dd className="text-xl font-bold text-foreground tabular-nums leading-tight">
                {counts.total}
              </dd>
            </div>
            <div className="px-3 sm:px-3.5 sm:first:ps-0 sm:last:pe-0 flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground whitespace-nowrap">Chờ chấm</dt>
              <dd
                className={cn(
                  "text-xl font-bold tabular-nums leading-tight",
                  counts.pending > 0 ? "text-primary" : "text-muted-foreground",
                )}
              >
                {counts.pending}
              </dd>
            </div>
            <div className="px-3 sm:px-3.5 sm:first:ps-0 sm:last:pe-0 flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground whitespace-nowrap">Lệch điểm</dt>
              <dd
                className={cn(
                  "text-xl font-bold tabular-nums leading-tight",
                  counts.outlier > 0 ? "text-warning-text" : "text-muted-foreground",
                )}
              >
                {counts.outlier}
              </dd>
            </div>
            <div className="px-3 sm:px-3.5 sm:first:ps-0 sm:last:pe-0 flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground whitespace-nowrap">Khiếu nại</dt>
              <dd
                className={cn(
                  "text-xl font-bold tabular-nums leading-tight",
                  counts.appealed > 0 ? "text-tertiary" : "text-muted-foreground",
                )}
              >
                {counts.appealed}
              </dd>
            </div>
            <div className="px-3 sm:px-3.5 sm:first:ps-0 sm:last:pe-0 flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground whitespace-nowrap">Quá hạn</dt>
              <dd
                className={cn(
                  "text-xl font-bold tabular-nums leading-tight",
                  counts.overdue > 0 ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {counts.overdue}
              </dd>
            </div>
            <div className="px-3 sm:px-3.5 sm:first:ps-0 sm:last:pe-0 flex flex-col-reverse">
              <dt className="text-xs text-muted-foreground whitespace-nowrap">Đã chấm</dt>
              <dd
                className={cn(
                  "text-xl font-bold tabular-nums leading-tight",
                  counts.graded > 0 ? "text-success" : "text-muted-foreground",
                )}
              >
                {counts.graded}
              </dd>
            </div>
          </dl>
        </header>

        {/* Unified Grading Queue Card: 2-Row Non-Overlapping Toolbar + Queue List / EmptyState */}
        <section className="bg-card rounded-2xl border border-border/80 overflow-hidden">
          <div className="px-4 py-3.5 border-b border-border/70 space-y-3">
            {/* Row 1: Search + Global Course Select + Reset */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="flex-1 min-w-0">
                <Input
                  type="text"
                  placeholder={
                    isCourseScoped
                      ? "Tìm theo tên học viên hoặc bài tập…"
                      : "Tìm theo học viên, bài tập hoặc khóa học…"
                  }
                  aria-label="Tìm kiếm bài nộp"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  startAdornment={<Search className="size-4" aria-hidden="true" />}
                  endAdornment={
                    searchQuery ? (
                      <IconButton
                        type="button"
                        variant="standard"
                        size="xs"
                        onClick={() => setSearchQuery("")}
                        aria-label="Xóa từ khóa tìm kiếm"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </IconButton>
                    ) : undefined
                  }
                />
              </div>

              {!isCourseScoped && (
                <div className="w-full sm:w-64 shrink-0">
                  <Select
                    value={selectedCourseFilter}
                    onValueChange={(val) => {
                      if (val) setSelectedCourseFilter(String(val));
                    }}
                  >
                    <Select.Trigger aria-label="Lọc bài nộp theo khóa học" className="w-full">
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
                </div>
              )}

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleResetFilters}
                  className="shrink-0"
                >
                  <X className="size-3.5" aria-hidden="true" />
                  <span>Xóa lọc</span>
                </Button>
              )}
            </div>

            {/* Row 2: Dedicated Status Filter Chips Row (zero overlap with dropdown/search) */}
            <div className="flex flex-wrap items-center gap-1.5">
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

            {isQueueTruncated && activeQueueMeta && (
              <div className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning-text">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Đang hiển thị {allRawItems.length} bài nộp gần nhất trong tổng số{" "}
                  {activeQueueMeta.totalCount} bài. Vui lòng chọn khóa học cụ thể để xem đầy đủ.
                </span>
              </div>
            )}
          </div>

          {isLoading ? (
            <div className="p-16 flex flex-col items-center justify-center gap-3">
              <Progress.Circular size="md" ariaLabel="Đang tải danh sách bài nộp trong hàng chờ" />
              <p className="text-sm font-medium text-muted-foreground">
                Đang tải danh sách bài nộp trong hàng chờ…
              </p>
            </div>
          ) : isError ? (
            <div className="p-6">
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
            <EmptyState
              variant="embedded"
              size="lg"
              icon={<CheckCircle2 className="size-6 text-success" aria-hidden="true" />}
              title="Hàng chờ chấm bài trống"
              description={
                hasActiveFilters
                  ? "Không có bài nộp nào khớp với bộ lọc hiện tại."
                  : "Không có bài nộp nào đang chờ xử lý. Tất cả bài làm của học viên đã được chấm và công bố kết quả."
              }
            />
          ) : isMobile ? (
            <div className="divide-y divide-border/60">
              {queueItems.map((item) => {
                const isItemOverdue = isSubmissionOverdue(item);
                const resolvedCourseTitle =
                  item.courseTitle || courseTitleMap.get(item.courseId) || item.courseId;

                return (
                  <div key={item.submissionId} className="p-4 space-y-3">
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
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline max-w-full min-w-0"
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
                  <Table.Head className="w-[22%]">Học viên</Table.Head>
                  <Table.Head className="w-[31%]">
                    {isCourseScoped ? "Bài tập" : "Bài tập & khóa học"}
                  </Table.Head>
                  <Table.Head className="w-[19%]">Trạng thái</Table.Head>
                  <Table.Head className="w-[10%]">Điểm</Table.Head>
                  <Table.Head className="w-[18%]">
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
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar
                            name={item.studentName}
                            src={item.studentAvatarUrl}
                            size="sm"
                            className="shrink-0"
                          />
                          <div className="min-w-0">
                            <span
                              className="font-semibold text-foreground text-sm block truncate"
                              title={item.studentName}
                            >
                              {item.studentName}
                            </span>
                            <span className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 tabular-nums">
                              <Clock className="size-3 shrink-0" aria-hidden="true" />
                              {item.submittedAt ? (
                                <time dateTime={item.submittedAt}>
                                  {new Date(item.submittedAt).toLocaleString("vi-VN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                    day: "2-digit",
                                    month: "2-digit",
                                  })}
                                </time>
                              ) : (
                                "—"
                              )}
                            </span>
                          </div>
                        </div>
                      </Table.Cell>

                      {/* Item Title (+ quiet Course link in Global Mode) */}
                      <Table.Cell className="max-w-xs">
                        <div className="min-w-0 space-y-0.5">
                          <span
                            className="font-semibold text-foreground text-sm leading-snug block line-clamp-1"
                            title={item.itemTitle}
                          >
                            {item.itemTitle}
                          </span>
                          {!isCourseScoped && item.courseId && (
                            <Link
                              href={`/studio/courses/${item.courseId}/grading`}
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary transition-colors max-w-full rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              title={`Mở không gian chấm bài của khóa: ${resolvedCourseTitle}`}
                            >
                              <BookOpen className="size-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{resolvedCourseTitle}</span>
                            </Link>
                          )}
                        </div>
                      </Table.Cell>

                      {/* Status & Peer Progress */}
                      <Table.Cell>
                        <div className="flex flex-col items-start gap-1 whitespace-nowrap">
                          <div>{renderStatusBadge(item, isItemOverdue)}</div>
                          <span className="text-xs text-muted-foreground flex items-center gap-1 tabular-nums">
                            <Users className="size-3 shrink-0" aria-hidden="true" />
                            {item.essayGradingMode === "INSTRUCTOR_ONLY"
                              ? "Chỉ giảng viên chấm"
                              : `Chấm chéo: ${item.peerReviewsCount}/${
                                  item.requiredPeerReviews > 0 ? item.requiredPeerReviews : 3
                                }`}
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
                      <Table.Cell>
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <IconButton
                            type="button"
                            variant="standard"
                            size="sm"
                            onClick={() => handleViewSubmission(item)}
                            aria-label={`Xem bài nộp của ${item.studentName}`}
                            title="Xem chi tiết bài nộp (không khóa giữ bài)"
                          >
                            <Eye className="size-4" aria-hidden="true" />
                          </IconButton>

                          {renderGradeActionButton(item, isItemOverdue)}
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
          )}
        </section>
      </main>

      {/* Pedagogical Workbench Dual-Pane Modal (kept mounted during close so Dialog exit animation plays) */}
      {selectedSubmissionId && (
        <EvaluationModal
          isOpen={isEvaluationModalOpen}
          submissionId={selectedSubmissionId}
          initialMode={evaluationModalMode}
          onClose={() => {
            setIsEvaluationModalOpen(false);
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
