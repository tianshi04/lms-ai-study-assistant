"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ButtonPrimitive } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { EnrolledStudent } from "@/gen/catalog/v1/catalog_pb";
import type { CalculatedWeek } from "../types";

export interface InstructorContentBottleneckCardProps {
  courseId?: string;
  bottleneckWeek: CalculatedWeek | null;
  rawStudents: EnrolledStudent[];
  selectedWeekFilter: number | null;
  onSelectWeekFilter: (weekNumber: number | null) => void;
}

export function InstructorContentBottleneckCard({
  courseId,
  bottleneckWeek,
  rawStudents,
  selectedWeekFilter,
  onSelectWeekFilter,
}: InstructorContentBottleneckCardProps) {
  // Gom Top 3 bài học đang có nhiều học viên chưa hoàn thành dừng lại nhất
  const topStuckItems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of rawStudents) {
      if (s.progressPercent >= 100) continue;
      const title = (s.lastAccessedItemTitle || "").trim();
      if (!title) continue;
      counts.set(title, (counts.get(title) || 0) + 1);
    }

    return Array.from(counts.entries())
      .map(([title, count]) => ({ title, count }))
      .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
      .slice(0, 3);
  }, [rawStudents]);

  // Tổng hợp tín hiệu bài kiểm tra & đánh giá
  const assessmentSignals = useMemo(() => {
    const quizStudents = rawStudents.filter((s) => (s.quizAttemptsCount || 0) > 0);
    const avgQuizScore =
      quizStudents.length > 0
        ? quizStudents.reduce((acc, s) => acc + (s.averageQuizScore || 0), 0) / quizStudents.length
        : null;

    const cooldownCount = rawStudents.filter((s) => s.isInCooldown).length;
    const peerOverdueCount = rawStudents.filter((s) => s.isPeerReviewOverdue).length;

    return {
      avgQuizScore,
      quizStudentsCount: quizStudents.length,
      cooldownCount,
      peerOverdueCount,
    };
  }, [rawStudents]);

  const stuckInBottleneck = bottleneckWeek
    ? Math.max(0, bottleneckWeek.reachedCount - bottleneckWeek.completedCount)
    : 0;
  const isBottleneckSelected =
    bottleneckWeek !== null && selectedWeekFilter === bottleneckWeek.weekNumber;

  const hasAnySignal =
    Boolean(bottleneckWeek) ||
    topStuckItems.length > 0 ||
    assessmentSignals.avgQuizScore !== null ||
    assessmentSignals.cooldownCount > 0 ||
    assessmentSignals.peerOverdueCount > 0;

  const bottleneckTitle = bottleneckWeek
    ? bottleneckWeek.title.trim().toLowerCase().startsWith(`tuần ${bottleneckWeek.weekNumber}`)
      ? bottleneckWeek.title
      : `Tuần ${bottleneckWeek.weekNumber} · ${bottleneckWeek.title}`
    : "";

  return (
    <section className="rounded-2xl bg-card border border-border/80 overflow-hidden">
      {/* Header đồng bộ với InstructorActionTasksCard */}
      <div className="px-4 py-3.5 border-b border-border/70 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground truncate">Điểm nghẽn bài giảng</h3>
        {courseId && (
          <Link
            href={`/studio/courses/${courseId}`}
            className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-0.5 shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Chỉnh sửa bài</span>
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      {!hasAnySignal ? (
        <div className="px-4 py-5 text-xs text-muted-foreground leading-relaxed">
          Chưa ghi nhận điểm nghẽn nổi bật — tiến độ học viên đang phân bổ đều giữa các tuần.
        </div>
      ) : (
        <div className="divide-y divide-border/70">
          {/* 1. Tuần chững nhiều nhất */}
          {bottleneckWeek ? (
            <ButtonPrimitive
              type="button"
              onClick={() =>
                onSelectWeekFilter(isBottleneckSelected ? null : bottleneckWeek.weekNumber)
              }
              className={cn(
                "w-full text-left px-4 py-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isBottleneckSelected
                  ? "bg-primary/5 border-s-2 border-s-primary"
                  : "hover:bg-muted/40",
              )}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Tuần chững nhiều nhất</span>
                <span className="font-medium text-foreground tabular-nums">
                  {stuckInBottleneck}/{bottleneckWeek.reachedCount} chưa qua
                </span>
              </div>

              <div
                className="text-xs font-semibold text-foreground mt-1 line-clamp-1"
                title={bottleneckTitle}
              >
                {bottleneckTitle}
              </div>

              <div className="mt-2 flex items-center gap-2.5">
                <div className="h-1.5 flex-1 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width,background-color]",
                      bottleneckWeek.dropRate >= 35 ? "bg-warning" : "bg-primary",
                    )}
                    style={{ width: `${Math.min(100, Math.max(4, bottleneckWeek.dropRate))}%` }}
                  />
                </div>
                <span className="text-xs font-semibold tabular-nums shrink-0 text-foreground">
                  {bottleneckWeek.dropRate}% dừng lại
                </span>
              </div>

              <div className="text-xs text-muted-foreground mt-1.5">
                {isBottleneckSelected
                  ? "Đang lọc danh sách theo tuần này (bấm để bỏ lọc)"
                  : "Bấm để lọc học viên đang ở tuần này"}
              </div>
            </ButtonPrimitive>
          ) : (
            <div className="px-4 py-3.5 text-xs text-muted-foreground">
              Chưa ghi nhận tuần có tỷ lệ dừng lại bất thường.
            </div>
          )}

          {/* 2. Top 3 bài học có nhiều học viên đang dừng nhất */}
          {topStuckItems.length > 0 && (
            <div className="px-4 py-3.5 space-y-2">
              <div className="text-xs font-medium text-muted-foreground">
                Bài học nhiều học viên đang dừng nhất
              </div>
              <ol className="divide-y divide-border/50">
                {topStuckItems.map((item, idx) => (
                  <li
                    key={item.title}
                    className="py-1.5 first:pt-0 last:pb-0 flex items-baseline justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex items-baseline gap-1.5">
                      <span className="text-xs font-medium text-muted-foreground tabular-nums shrink-0">
                        {idx + 1}.
                      </span>
                      <span className="font-medium text-foreground truncate" title={item.title}>
                        {item.title}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-foreground tabular-nums shrink-0">
                      {item.count} học viên
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* 3. Tín hiệu bài kiểm tra & đánh giá */}
          <div className="px-4 py-3 bg-surface-container-low/40 flex items-center justify-between gap-2 flex-wrap text-xs text-muted-foreground tabular-nums">
            <span>
              Điểm TB kiểm tra:{" "}
              <strong className="text-foreground font-semibold">
                {assessmentSignals.avgQuizScore !== null
                  ? `${assessmentSignals.avgQuizScore.toFixed(1)}/10`
                  : "Chưa có"}
              </strong>
            </span>

            {assessmentSignals.cooldownCount > 0 ? (
              <span className="font-medium text-foreground inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-warning shrink-0" aria-hidden="true" />
                Tạm khóa kiểm tra: {assessmentSignals.cooldownCount}
              </span>
            ) : assessmentSignals.peerOverdueCount > 0 ? (
              <span className="font-medium text-foreground inline-flex items-center gap-1.5">
                <span className="size-1.5 rounded-full bg-warning shrink-0" aria-hidden="true" />
                Quá hạn chấm chéo: {assessmentSignals.peerOverdueCount}
              </span>
            ) : (
              <span>Không có ca tạm khóa</span>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
