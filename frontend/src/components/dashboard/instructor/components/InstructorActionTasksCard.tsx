"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { CheckSquare, MessageSquare, ChevronRight, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { ButtonPrimitive } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import type { OverviewActionTask } from "../types";
import { useGradingQueueQuery } from "@/lib/query_hooks";
import { useForumThreadsQuery } from "@/lib/queries/useForumQueries";
import { GradingQueueStatus } from "@/gen/assessment/v1/assessment_pb";

interface InstructorActionTasksCardProps {
  tasks?: OverviewActionTask[];
  totalPendingCount?: number;
  totalGradingCount?: number;
  totalQaCount?: number;
  totalOverdueCount?: number;
  primaryActionUrl?: string;
  courseId?: string;
  courseTitle?: string;
  behindCount?: number;
  onFilterBehind?: () => void;
  loadingGrading?: boolean;
  loadingQa?: boolean;
}

export function InstructorActionTasksCard({
  tasks,
  totalPendingCount: _totalPendingCount,
  totalGradingCount,
  totalQaCount,
  totalOverdueCount: _totalOverdueCount = 0,
  primaryActionUrl,
  courseId,
  courseTitle = "Khóa học",
  behindCount = 0,
  onFilterBehind,
  loadingGrading: loadingGradingProp = false,
  loadingQa: loadingQaProp = false,
}: InstructorActionTasksCardProps) {
  const isOverview = !courseId;

  // 1. Dữ liệu khi xem ở Chế độ Chi tiết 1 môn học cụ thể
  const { data: gradingData, isLoading: loadingGrading } = useGradingQueueQuery(
    { courseId: courseId || "", status: GradingQueueStatus.ALL },
    { enabled: !!courseId },
  );

  const { data: courseThreads, isLoading: loadingThreads } = useForumThreadsQuery(
    courseId || "",
    undefined,
    {
      enabled: !!courseId && totalQaCount === undefined,
    },
  );

  const queueItems = useMemo(() => gradingData?.items || [], [gradingData]);

  const coursePendingGradingCount = useMemo(() => {
    return queueItems.filter((i) => i.status !== GradingQueueStatus.GRADED).length;
  }, [queueItems]);

  const coursePendingQaCount = useMemo(() => {
    if (totalQaCount !== undefined) return totalQaCount;
    if (!courseThreads) return 0;
    return courseThreads.filter((th) => {
      const r = (th.authorRole || "").toUpperCase();
      const isStaff =
        r.includes("INSTRUCTOR") ||
        r.includes("GIẢNG VIÊN") ||
        r === "2" ||
        r.includes("TA") ||
        r === "3" ||
        r.includes("ADMIN");
      const titleLower = th.title.trim().toLowerCase();
      const isAnnouncement =
        titleLower.startsWith("[thông báo]") ||
        titleLower.startsWith("[thong bao]") ||
        titleLower.startsWith("[announcement]");
      const hasStaffReply = th.replies?.some((reply) => reply.isStaffAnswer);
      return !th.isStaffPinned && !isStaff && !isAnnouncement && !hasStaffReply;
    }).length;
  }, [totalQaCount, courseThreads]);

  // 2. Dữ liệu khi xem ở Chế độ Tổng quan toàn bộ các môn học
  const overviewTasks = useMemo(() => tasks || [], [tasks]);

  const overviewGradingCount = useMemo(() => {
    if (totalGradingCount !== undefined) return totalGradingCount;
    return overviewTasks.filter((t) => t.type === "grading").length;
  }, [totalGradingCount, overviewTasks]);

  const overviewQaCount = useMemo(() => {
    if (totalQaCount !== undefined) return totalQaCount;
    return overviewTasks.filter((t) => t.type === "video_qa").length;
  }, [totalQaCount, overviewTasks]);

  const topGradingTask = useMemo(() => {
    return overviewTasks.find((t) => t.type === "grading");
  }, [overviewTasks]);

  const topQaTask = useMemo(() => {
    return overviewTasks.find((t) => t.type === "video_qa");
  }, [overviewTasks]);

  // 3. Hợp nhất chỉ số giữa 2 chế độ (Unified Metrics)
  const effectiveGradingCount = isOverview ? overviewGradingCount : coursePendingGradingCount;
  const effectiveQaCount = isOverview ? overviewQaCount : coursePendingQaCount;
  const effectiveBehindCount = behindCount;

  const isLoadingGrading = isOverview ? loadingGradingProp : loadingGrading;
  const isLoadingQa = isOverview ? loadingQaProp : totalQaCount === undefined && loadingThreads;

  return (
    <section className="rounded-2xl bg-card border border-border/80 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-border/70">
        <h3 className="text-sm font-semibold text-foreground">Việc cần xử lý</h3>
        <p
          className="text-xs text-muted-foreground truncate mt-0.5"
          title={courseId ? courseTitle : "Tất cả khóa học giảng dạy"}
        >
          {courseId ? courseTitle : "Tất cả khóa học giảng dạy"}
        </p>
      </div>

      {/* Danh sách nhóm công việc phẳng (Mỗi dòng là một mục bấm trực tiếp) */}
      <div className="divide-y divide-border/70">
        {/* Nhóm 1: Hàng chờ chấm bài */}
        <Link
          href={
            courseId
              ? `/studio/courses/${courseId}/grading`
              : topGradingTask?.actionUrl || primaryActionUrl || "/studio/grading"
          }
          className="px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-muted/40 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          title={
            isOverview && topGradingTask?.courseTitle
              ? `Vào chấm bài môn ${topGradingTask.courseTitle}`
              : "Vào bàn làm việc chấm bài"
          }
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckSquare
              className={cn(
                "size-4 mt-0.5 shrink-0",
                !isLoadingGrading && effectiveGradingCount > 0
                  ? "text-primary"
                  : "text-muted-foreground",
              )}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                  Hàng chờ chấm bài
                </span>
                {!isLoadingGrading && effectiveGradingCount > 0 && (
                  <span className="inline-flex animate-fade-in">
                    <Badge variant="primary" size="sm">
                      {effectiveGradingCount}
                    </Badge>
                  </span>
                )}
              </div>
              {isLoadingGrading ? (
                <Skeleton className="h-3.5 w-36 mt-1" aria-hidden="true" />
              ) : (
                <p className="text-xs text-muted-foreground mt-0.5 animate-fade-in">
                  {effectiveGradingCount > 0
                    ? courseId
                      ? `${effectiveGradingCount} bài tập cần chấm trong lớp`
                      : `${effectiveGradingCount} bài tập cần chấm trên các lớp`
                    : "Không có bài nộp nào cần chấm"}
                </p>
              )}
              {!isLoadingGrading &&
                isOverview &&
                topGradingTask?.courseTitle &&
                effectiveGradingCount > 0 && (
                  <p className="text-xs text-muted-foreground mt-1 truncate">
                    Ưu tiên:{" "}
                    <span className="font-medium text-foreground">
                      {topGradingTask.courseTitle}
                    </span>
                  </p>
                )}
            </div>
          </div>
          <ChevronRight
            className="size-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0 mt-0.5"
            aria-hidden="true"
          />
        </Link>

        {/* Nhóm 2: Hỏi đáp & Thảo luận */}
        <Link
          href={
            courseId ? `/studio/courses/${courseId}/qna` : topQaTask?.actionUrl || "/studio/qna"
          }
          className="px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-muted/40 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          title={
            courseId
              ? `Vào diễn đàn thảo luận môn ${courseTitle}`
              : isOverview && topQaTask?.courseTitle
                ? `Xem thảo luận môn ${topQaTask.courseTitle}`
                : "Vào diễn đàn thảo luận"
          }
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <MessageSquare
              className={cn(
                "size-4 mt-0.5 shrink-0",
                !isLoadingQa && effectiveQaCount > 0 ? "text-primary" : "text-muted-foreground",
              )}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                  Hỏi đáp &amp; Thảo luận
                </span>
                {!isLoadingQa && effectiveQaCount > 0 && (
                  <span className="inline-flex animate-fade-in">
                    <Badge variant="primary" size="sm">
                      {effectiveQaCount}
                    </Badge>
                  </span>
                )}
              </div>
              {isLoadingQa ? (
                <Skeleton className="h-3.5 w-40 mt-1" aria-hidden="true" />
              ) : (
                <p className="text-xs text-muted-foreground mt-0.5 animate-fade-in">
                  {effectiveQaCount > 0
                    ? courseId
                      ? `${effectiveQaCount} câu hỏi chờ phản hồi trong lớp`
                      : `${effectiveQaCount} câu hỏi chờ phản hồi trên các lớp`
                    : "Không có câu hỏi nào cần giải đáp"}
                </p>
              )}
              {!isLoadingQa && isOverview && topQaTask?.courseTitle && effectiveQaCount > 0 && (
                <p className="text-xs text-muted-foreground mt-1 truncate">
                  Ưu tiên:{" "}
                  <span className="font-medium text-foreground">{topQaTask.courseTitle}</span>
                </p>
              )}
            </div>
          </div>
          <ChevronRight
            className="size-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0 mt-0.5"
            aria-hidden="true"
          />
        </Link>

        {/* Nhóm 3: Học viên chậm tiến độ */}
        {!courseId && effectiveBehindCount > 0 && (
          <ButtonPrimitive
            type="button"
            onClick={onFilterBehind}
            disabled={!onFilterBehind}
            className="w-full px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-muted/40 transition-colors group text-left cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle
                className="size-4 mt-0.5 shrink-0 text-warning-text"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">Học viên cần hỗ trợ</span>
                  <Badge variant="warning" size="sm">
                    {effectiveBehindCount}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Vắng mặt, chậm lộ trình hoặc vướng bài đánh giá trên các lớp
                </p>
              </div>
            </div>
            {onFilterBehind && (
              <ChevronRight
                className="size-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
          </ButtonPrimitive>
        )}
      </div>
    </section>
  );
}
