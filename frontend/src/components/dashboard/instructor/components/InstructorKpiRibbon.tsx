"use client";

import React from "react";
import { Star } from "lucide-react";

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
}: InstructorKpiRibbonProps) {
  return (
    <dl className="grid grid-cols-2 lg:grid-cols-4 rounded-2xl bg-card border border-border/80 divide-y lg:divide-y-0 lg:divide-x divide-border/70 overflow-hidden">
      {/* 1. Tổng Học Viên & Phân tầng Gói học */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5 border-r lg:border-r-0 border-border/70">
        <dt className="text-xs font-medium text-muted-foreground truncate">
          {viewMode === "all" ? "Tổng học viên" : "Học viên ghi danh"}
        </dt>
        <dd className="text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? "…" : totalStudents}
        </dd>
        <dd className="text-xs text-muted-foreground truncate">
          {loading
            ? "Đang tải…"
            : paidStudentsCount !== undefined
              ? `${paidStudentsCount} chính thức · ${auditStudentsCount || 0} học thử`
              : viewMode === "all"
                ? "Tất cả các khóa phụ trách"
                : "Học viên trong lớp này"}
        </dd>
      </div>

      {/* 2. Tiến Độ & Thời Lượng Học Thực Tế */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5">
        <dt className="text-xs font-medium text-muted-foreground truncate">
          Tiến độ &amp; Thời lượng học
        </dt>
        <dd className="text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? "…" : `${Math.round(avgCompletionRate)}%`}
        </dd>
        <dd className="text-xs text-muted-foreground truncate">
          {loading
            ? "Đang tải…"
            : paidLearningHours !== undefined && auditLearningHours !== undefined
              ? `${paidLearningHours}h chính thức · ${auditLearningHours}h học thử`
              : avgCompletionRate >= 60
                ? "Tiến độ học tập ổn định"
                : "Cần theo dõi & đôn đốc"}
        </dd>
      </div>

      {/* 3. Đánh Giá Chất Lượng */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5 border-r lg:border-r-0 border-border/70">
        <dt className="text-xs font-medium text-muted-foreground truncate">Đánh giá chất lượng</dt>
        <dd className="inline-flex items-center gap-1.5 text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? (
            "…"
          ) : (
            <>
              <span>{typeof avgRating === "number" ? avgRating.toFixed(1) : avgRating}</span>
              <Star className="size-4 fill-amber-400 text-amber-400 shrink-0" aria-hidden="true" />
            </>
          )}
        </dd>
        <dd className="text-xs text-muted-foreground truncate">
          {loading ? "Đang tải…" : `${reviewCount} đánh giá từ học viên`}
        </dd>
      </div>

      {/* 4. Chứng Chỉ Đã Cấp */}
      <div className="p-4 sm:p-5 flex flex-col justify-between gap-1.5">
        <dt className="text-xs font-medium text-muted-foreground truncate">Chứng chỉ đã cấp</dt>
        <dd className="text-2xl font-bold tracking-tight text-foreground tabular-nums leading-tight">
          {loading ? "…" : totalCertificates}
        </dd>
        <dd className="text-xs text-muted-foreground truncate">
          {viewMode === "all" ? "Chứng chỉ số đã xác thực" : "Học viên đã tốt nghiệp"}
        </dd>
      </div>
    </dl>
  );
}
