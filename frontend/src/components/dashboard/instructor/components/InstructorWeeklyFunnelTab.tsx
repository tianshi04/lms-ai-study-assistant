"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Award } from "lucide-react";
import type { CalculatedWeek } from "../types";

export interface InstructorWeeklyFunnelTabProps {
  calculatedWeeks: CalculatedWeek[];
  bottleneckWeek: CalculatedWeek | null;
  selectedWeekFilter: number | null;
  onSelectWeekFilter: (weekNumber: number | null) => void;
  totalStudents: number;
  weeklyCohortFilter?: "ALL" | "PAID" | "AUDIT";
  onSelectCohortFilter?: (cohort: "ALL" | "PAID" | "AUDIT") => void;
  paidCount?: number;
  auditCount?: number;
}

export function InstructorWeeklyFunnelTab({
  calculatedWeeks,
  bottleneckWeek,
  selectedWeekFilter,
  onSelectWeekFilter,
  totalStudents,
  weeklyCohortFilter = "PAID",
  onSelectCohortFilter,
  paidCount = 0,
  auditCount = 0,
}: InstructorWeeklyFunnelTabProps) {
  const cohortDenominator =
    weeklyCohortFilter === "PAID"
      ? paidCount
      : weeklyCohortFilter === "AUDIT"
        ? auditCount
        : totalStudents;

  return (
    <div className="space-y-4">
      {/* Header: Tiêu đề, Bộ lọc Gói & Cảnh báo điểm nghẽn */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-1">
        <div>
          <p className="text-xs font-bold text-foreground">Tiến độ hoàn thành theo tuần học</p>
          <p className="text-[11px] text-muted-foreground">
            Theo dõi mức độ hoàn thành qua từng tuần để phát hiện rào cản kiến thức:
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Bộ lọc phân loại Gói học để loại bỏ điểm nghẽn ảo */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-muted/60 border border-outline-variant/60">
            <button
              type="button"
              onClick={() => onSelectCohortFilter?.("ALL")}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                weeklyCohortFilter === "ALL"
                  ? "bg-surface text-primary shadow-xs font-black"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Tất cả ({totalStudents})
            </button>
            <button
              type="button"
              onClick={() => onSelectCohortFilter?.("PAID")}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                weeklyCohortFilter === "PAID"
                  ? "bg-surface text-primary shadow-xs font-black"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title="Đo lường tiến độ chuẩn xác của học viên chính thức (không bị nhiễu do giới hạn tài khoản học thử)"
            >
              Chính thức ({paidCount})
            </button>
            <button
              type="button"
              onClick={() => onSelectCohortFilter?.("AUDIT")}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                weeklyCohortFilter === "AUDIT"
                  ? "bg-surface text-primary shadow-xs font-black"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              title="Theo dõi học viên học thử Tuần 1"
            >
              Học thử ({auditCount})
            </button>
          </div>

          {bottleneckWeek ? (
            <span className="px-2.5 py-1 rounded-lg bg-warning/15 text-foreground border border-warning/35 text-[11px] font-bold flex items-center gap-1.5 shrink-0">
              <AlertTriangle className="w-3.5 h-3.5 text-warning-text" aria-hidden="true" />
              Điểm nghẽn: Tuần {bottleneckWeek.weekNumber} (-{bottleneckWeek.dropRate}%)
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-lg bg-success/10 text-success text-[11px] font-bold flex items-center gap-1.5 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Tiến độ ổn định
            </span>
          )}
        </div>
      </div>

      {calculatedWeeks.length === 0 ? (
        <div className="p-8 text-center rounded-2xl bg-surface border border-outline-variant/60 text-xs text-muted-foreground">
          Khóa học này chưa thiết lập đề cương các tuần học (Syllabus).
        </div>
      ) : (
        /* SƠ ĐỒ LỘ TRÌNH TUẦN HỌC & TỶ LỆ HOÀN THÀNH */
        <div className="space-y-3">
          <div
            className={`grid gap-3 ${
              calculatedWeeks.length === 1
                ? "grid-cols-1"
                : calculatedWeeks.length === 2
                  ? "grid-cols-1 sm:grid-cols-2"
                  : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
            }`}
          >
            {calculatedWeeks.map((week, idx) => {
              const isBottleneck = bottleneckWeek?.weekNumber === week.weekNumber;
              const isSelected = selectedWeekFilter === week.weekNumber;
              const isLastWeek = idx === calculatedWeeks.length - 1;

              return (
                <button
                  type="button"
                  key={week.id}
                  onClick={() => {
                    onSelectWeekFilter(isSelected ? null : week.weekNumber);
                  }}
                  className={`w-full text-left p-4 rounded-2xl border transition-colors cursor-pointer flex flex-col justify-between relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    isSelected
                      ? "bg-primary/10 border-primary ring-2 ring-primary/35 shadow-sm"
                      : isBottleneck
                        ? "bg-warning/10 border-warning/40 hover:border-warning shadow-xs"
                        : "bg-surface border-outline-variant/60 hover:border-primary/50"
                  }`}
                >
                  {/* Header bước */}
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                          isBottleneck
                            ? "bg-warning text-warning-foreground"
                            : week.passRate >= 80
                              ? "bg-success text-success-foreground"
                              : "bg-primary text-primary-foreground"
                        }`}
                      >
                        {week.weekNumber}
                      </span>
                      <span className="text-xs font-bold text-foreground truncate">
                        {week.title}
                      </span>
                    </div>

                    <span
                      className={`font-mono tabular-nums text-xs font-bold shrink-0 ${
                        isBottleneck
                          ? "text-foreground"
                          : week.passRate >= 80
                            ? "text-success"
                            : "text-primary"
                      }`}
                    >
                      {week.passRate}%
                    </span>
                  </div>

                  {/* Thanh tiến độ tuần */}
                  <div className="my-3 space-y-1 w-full">
                    <div className="w-full h-2 rounded-full overflow-hidden bg-muted">
                      {week.passRate > 0 && (
                        <div
                          style={{ width: `${week.passRate}%` }}
                          className={`h-full rounded-full transition-all min-w-0 ${
                            isBottleneck
                              ? "bg-warning"
                              : week.passRate >= 80
                                ? "bg-success"
                                : "bg-primary"
                          }`}
                        />
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-muted-foreground">
                      <span>
                        {week.completedCount}/{cohortDenominator} học viên hoàn thành
                      </span>
                      {week.dropRate > 0 && (
                        <span className="text-foreground font-semibold">
                          -{week.dropRate}% dừng lại
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Footer bước: Nhãn cảnh báo & Nút lọc */}
                  <div className="pt-2 border-t border-outline-variant/40 flex items-center justify-between text-[11px] w-full">
                    {isBottleneck ? (
                      <span className="text-foreground font-semibold flex items-center gap-1 text-[10px]">
                        <AlertTriangle className="w-3 h-3 text-warning-text" aria-hidden="true" />{" "}
                        Điểm nghẽn chính
                      </span>
                    ) : isLastWeek && week.passRate > 0 ? (
                      <span className="text-success font-bold flex items-center gap-1 text-[10px]">
                        <Award className="w-3 h-3" aria-hidden="true" /> Cấp chứng chỉ
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-[10px]">
                        {isSelected ? "Đang lọc tuần này" : "Bấm để lọc học viên"}
                      </span>
                    )}

                    <span className="text-primary font-bold text-[10px] inline-flex items-center gap-0.5">
                      {isSelected ? "Bỏ lọc" : "Lọc học viên →"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
