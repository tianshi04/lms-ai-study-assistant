"use client";

import React from "react";
import { Star } from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";

interface InstructorKpiRibbonProps {
  viewMode: "all" | "specific";
  totalStudents: number;
  paidStudentsCount?: number;
  auditStudentsCount?: number;
  avgCompletionRate: number;
  avgRating: string | number;
  reviewCount: number;
  totalCertificates: number;
  paidLearningHours?: number;
  auditLearningHours?: number;
  loading?: boolean;
  ratingLoading?: boolean;
}

export function InstructorKpiRibbon({
  viewMode,
  totalStudents,
  paidStudentsCount,
  auditStudentsCount,
  avgCompletionRate,
  avgRating,
  reviewCount,
  totalCertificates,
  paidLearningHours,
  auditLearningHours,
  loading = false,
  ratingLoading,
}: InstructorKpiRibbonProps) {
  const isRatingLoading = ratingLoading ?? loading;

  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 rounded-2xl bg-card border border-border/80 divide-y lg:divide-y-0 lg:divide-x divide-border/70 overflow-hidden">
      {/* 1. Tổng Học Viên & Phân tầng Gói học */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5 border-r lg:border-r-0 border-border/70">
        <dt className="text-xs font-medium text-muted-foreground truncate">
          {viewMode === "all" ? "Tổng học viên" : "Học viên ghi danh"}
        </dt>
        <dd className="min-h-8 flex items-center text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? (
            <Skeleton className="h-7 w-16" aria-hidden="true" />
          ) : (
            <span className="animate-fade-in">{totalStudents}</span>
          )}
        </dd>
        <dd className="min-h-4 flex items-center text-xs text-muted-foreground truncate">
          {loading ? (
            <Skeleton className="h-3.5 w-32" aria-hidden="true" />
          ) : (
            <span className="truncate animate-fade-in">
              {paidStudentsCount !== undefined
                ? `${paidStudentsCount} chính thức · ${auditStudentsCount || 0} học thử`
                : viewMode === "all"
                  ? "Tất cả các khóa phụ trách"
                  : "Học viên trong lớp này"}
            </span>
          )}
        </dd>
      </div>

      {/* 2. Tiến Độ & Thời Lượng Học Thực Tế */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5">
        <dt className="text-xs font-medium text-muted-foreground truncate">
          Tiến độ &amp; Thời lượng học
        </dt>
        <dd className="min-h-8 flex items-center text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? (
            <Skeleton className="h-7 w-16" aria-hidden="true" />
          ) : (
            <span className="animate-fade-in">{`${Math.round(avgCompletionRate)}%`}</span>
          )}
        </dd>
        <dd className="min-h-4 flex items-center text-xs text-muted-foreground truncate">
          {loading ? (
            <Skeleton className="h-3.5 w-36" aria-hidden="true" />
          ) : (
            <span className="truncate animate-fade-in">
              {paidLearningHours !== undefined && auditLearningHours !== undefined
                ? `${paidLearningHours}h chính thức · ${auditLearningHours}h học thử`
                : avgCompletionRate >= 60
                  ? "Tiến độ học tập ổn định"
                  : "Cần theo dõi & đôn đốc"}
            </span>
          )}
        </dd>
      </div>

      {/* 3. Đánh Giá Chất Lượng */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5 border-r lg:border-r-0 border-border/70">
        <dt className="text-xs font-medium text-muted-foreground truncate">Đánh giá chất lượng</dt>
        <dd className="min-h-8 inline-flex items-center gap-1.5 text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {isRatingLoading ? (
            <Skeleton className="h-7 w-16" aria-hidden="true" />
          ) : (
            <span className="inline-flex items-center gap-1.5 animate-fade-in">
              <span>{typeof avgRating === "number" ? avgRating.toFixed(1) : avgRating}</span>
              <Star className="size-4 fill-amber-400 text-amber-400 shrink-0" aria-hidden="true" />
            </span>
          )}
        </dd>
        <dd className="min-h-4 flex items-center text-xs text-muted-foreground truncate">
          {isRatingLoading ? (
            <Skeleton className="h-3.5 w-32" aria-hidden="true" />
          ) : (
            <span className="truncate animate-fade-in">{`${reviewCount} đánh giá từ học viên`}</span>
          )}
        </dd>
      </div>

      {/* 4. Chứng Chỉ Đã Cấp */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5">
        <dt className="text-xs font-medium text-muted-foreground truncate">Chứng chỉ đã cấp</dt>
        <dd className="min-h-8 flex items-center text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? (
            <Skeleton className="h-7 w-14" aria-hidden="true" />
          ) : (
            <span className="animate-fade-in">{totalCertificates}</span>
          )}
        </dd>
        <dd className="min-h-4 flex items-center text-xs text-muted-foreground truncate">
          {loading ? (
            <Skeleton className="h-3.5 w-32" aria-hidden="true" />
          ) : (
            <span className="truncate animate-fade-in">
              {viewMode === "all" ? "Chứng chỉ số đã xác thực" : "Học viên đã tốt nghiệp"}
            </span>
          )}
        </dd>
      </div>
    </dl>
  );
}
