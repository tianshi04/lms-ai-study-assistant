"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Award, BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/utils";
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
      {/* Header: Tiêu đề, Bộ lọc Gói & Trạng thái điểm nghẽn */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/70">
        <div>
          <p className="text-xs font-semibold text-foreground">Tiến độ hoàn thành theo tuần học</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Chọn một tuần để lọc nhanh danh sách học viên đang dừng tại tuần đó.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip
              variant="filter"
              selected={weeklyCohortFilter === "ALL"}
              onClick={() => onSelectCohortFilter?.("ALL")}
              className="shrink-0"
            >
              Tất cả ({totalStudents})
            </Chip>
            <Chip
              variant="filter"
              selected={weeklyCohortFilter === "PAID"}
              onClick={() => onSelectCohortFilter?.("PAID")}
              className="shrink-0"
              title="Đo lường tiến độ chuẩn xác của học viên chính thức"
            >
              Chính thức ({paidCount})
            </Chip>
            <Chip
              variant="filter"
              selected={weeklyCohortFilter === "AUDIT"}
              onClick={() => onSelectCohortFilter?.("AUDIT")}
              className="shrink-0"
              title="Theo dõi học viên học thử Tuần 1"
            >
              Học thử ({auditCount})
            </Chip>
          </div>

          {bottleneckWeek ? (
            <Badge variant="warning" size="sm">
              <AlertTriangle className="size-3 mr-1" aria-hidden="true" />
              Điểm nghẽn: Tuần {bottleneckWeek.weekNumber} (-{bottleneckWeek.dropRate}%)
            </Badge>
          ) : (
            <Badge variant="success" size="sm">
              <CheckCircle2 className="size-3 mr-1" aria-hidden="true" />
              Tiến độ ổn định
            </Badge>
          )}
        </div>
      </div>

      {calculatedWeeks.length === 0 ? (
        <div className="py-6">
          <EmptyState
            size="sm"
            icon={<BookOpen className="size-5 text-muted-foreground" aria-hidden="true" />}
            title="Chưa có cấu trúc tuần học"
            description="Khóa học này chưa thiết lập đề cương các tuần học."
          />
        </div>
      ) : (
        <div
          className={cn(
            "grid gap-3",
            calculatedWeeks.length === 1
              ? "grid-cols-1"
              : calculatedWeeks.length === 2
                ? "grid-cols-1 sm:grid-cols-2"
                : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {calculatedWeeks.map((week, idx) => {
            const isBottleneck = bottleneckWeek?.weekNumber === week.weekNumber;
            const isSelected = selectedWeekFilter === week.weekNumber;
            const isLastWeek = idx === calculatedWeeks.length - 1;

            return (
              <ButtonPrimitive
                type="button"
                key={week.id}
                aria-pressed={isSelected}
                onClick={() => {
                  onSelectWeekFilter(isSelected ? null : week.weekNumber);
                }}
                className={cn(
                  "w-full text-left p-4 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  isSelected
                    ? "bg-primary/5 border-primary/50"
                    : isBottleneck
                      ? "bg-surface-container-low/40 border-border/70 border-s-2 border-s-warning hover:bg-muted/40"
                      : "bg-surface-container-low/40 border-border/70 hover:bg-muted/40 hover:border-border",
                )}
              >
                {/* Header bước */}
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "size-6 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums shrink-0",
                        isBottleneck
                          ? "bg-warning/15 text-warning-text"
                          : week.passRate >= 80
                            ? "bg-success/15 text-success"
                            : "bg-primary/10 text-primary",
                      )}
                    >
                      {week.weekNumber}
                    </span>
                    <span className="text-xs font-semibold text-foreground truncate">
                      {week.title}
                    </span>
                  </div>

                  <span
                    className={cn(
                      "tabular-nums text-xs font-semibold shrink-0",
                      isBottleneck
                        ? "text-warning-text"
                        : week.passRate >= 80
                          ? "text-success"
                          : "text-foreground",
                    )}
                  >
                    {week.passRate}%
                  </span>
                </div>

                {/* Thanh tiến độ tuần */}
                <div className="space-y-1.5 w-full">
                  <div className="w-full h-1.5 rounded-full overflow-hidden bg-muted">
                    {week.passRate > 0 && (
                      <div
                        style={{ width: `${week.passRate}%` }}
                        className={cn(
                          "h-full rounded-full transition-[width,background-color] min-w-0",
                          isBottleneck
                            ? "bg-warning"
                            : week.passRate >= 80
                              ? "bg-success"
                              : "bg-primary",
                        )}
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
                    <span>
                      {week.completedCount}/{cohortDenominator} hoàn thành
                    </span>
                    {week.dropRate > 0 && (
                      <span className="text-foreground font-medium">-{week.dropRate}% dừng</span>
                    )}
                  </div>
                </div>

                {/* Footer trạng thái */}
                <div className="pt-2 border-t border-border/60 flex items-center justify-between text-xs w-full">
                  {isBottleneck ? (
                    <span className="text-warning-text font-medium inline-flex items-center gap-1">
                      <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                      Điểm nghẽn chính
                    </span>
                  ) : isLastWeek && week.passRate > 0 ? (
                    <span className="text-success font-medium inline-flex items-center gap-1">
                      <Award className="size-3 shrink-0" aria-hidden="true" />
                      Cấp chứng chỉ
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {isSelected ? "Đang lọc tuần này" : "Bấm để lọc"}
                    </span>
                  )}

                  {isSelected && <span className="text-primary font-medium">Bỏ lọc</span>}
                </div>
              </ButtonPrimitive>
            );
          })}
        </div>
      )}
    </div>
  );
}
