"use client";

import React from "react";
import { Users, Star, Award, Clock } from "lucide-react";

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
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* 1. Tổng Học Viên & Phân tầng Gói học */}
      <div className="p-4 sm:p-5 rounded-2xl bg-surface-container-low border border-outline-variant/70 shadow-xs flex flex-col justify-between gap-3 transition-colors hover:border-primary/40">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted-foreground truncate">
            {viewMode === "all" ? "Tổng học viên" : "Học viên ghi danh"}
          </p>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-[28px] font-bold tracking-tight text-foreground font-mono tabular-nums leading-none">
            {loading ? "…" : totalStudents}
          </div>
          <p className="text-[11px] text-muted-foreground mt-2 truncate">
            {loading
              ? "Đang tải dữ liệu…"
              : paidStudentsCount !== undefined
                ? `${paidStudentsCount} chính thức · ${auditStudentsCount || 0} học thử`
                : viewMode === "all"
                  ? "Tất cả các khóa phụ trách"
                  : "Học viên trong lớp này"}
          </p>
        </div>
      </div>

      {/* 2. Tiến Độ & Thời Lượng Học Thực Tế */}
      <div className="p-4 sm:p-5 rounded-2xl bg-surface-container-low border border-outline-variant/70 shadow-xs flex flex-col justify-between gap-3 transition-colors hover:border-primary/40">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted-foreground truncate">
            Tiến độ &amp; Thời lượng học
          </p>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-[28px] font-bold tracking-tight text-foreground font-mono tabular-nums leading-none">
            {loading ? "…" : `${Math.round(avgCompletionRate)}%`}
          </div>
          <p className="text-[11px] text-muted-foreground mt-2 truncate">
            {loading
              ? "Đang tải dữ liệu…"
              : paidLearningHours !== undefined && auditLearningHours !== undefined
                ? `${paidLearningHours}h chính thức · ${auditLearningHours}h học thử`
                : avgCompletionRate >= 60
                  ? "Tiến độ học tập ổn định"
                  : "Cần theo dõi & đôn đốc học viên"}
          </p>
        </div>
      </div>

      {/* 3. Đánh Giá Chất Lượng */}
      <div className="p-4 sm:p-5 rounded-2xl bg-surface-container-low border border-outline-variant/70 shadow-xs flex flex-col justify-between gap-3 transition-colors hover:border-primary/40">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted-foreground truncate">
            Đánh giá chất lượng
          </p>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Star className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div>
          <div className="inline-flex items-center gap-1.5 text-2xl sm:text-[28px] font-bold tracking-tight text-foreground font-mono tabular-nums leading-none">
            {loading ? (
              "…"
            ) : (
              <>
                <span>{typeof avgRating === "number" ? avgRating.toFixed(1) : avgRating}</span>
                <Star
                  className="w-4 h-4 sm:w-5 sm:h-5 fill-amber-400 text-amber-400 shrink-0"
                  aria-hidden="true"
                />
              </>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground mt-2 truncate">
            {loading ? "Đang tải dữ liệu…" : `${reviewCount} đánh giá từ học viên`}
          </p>
        </div>
      </div>

      {/* 4. Chứng Chỉ Đã Cấp */}
      <div className="p-4 sm:p-5 rounded-2xl bg-surface-container-low border border-outline-variant/70 shadow-xs flex flex-col justify-between gap-3 transition-colors hover:border-primary/40">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted-foreground truncate">Chứng chỉ đã cấp</p>
          <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
        <div>
          <div className="text-2xl sm:text-[28px] font-bold tracking-tight text-foreground font-mono tabular-nums leading-none">
            {loading ? "…" : totalCertificates}
          </div>
          <p className="text-[11px] text-muted-foreground mt-2 truncate">
            {viewMode === "all" ? "Chứng chỉ số đã xác thực" : "Học viên đã tốt nghiệp"}
          </p>
        </div>
      </div>
    </div>
  );
}
