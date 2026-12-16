"use client";

import React, { useMemo } from "react";
import { Star, Clock, Calendar } from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import type { HeatmapCell } from "@/gen/catalog/v1/catalog_pb";

interface InstructorActivityHeatmapProps {
  heatmap: HeatmapCell[];
  loading?: boolean;
}

const DAYS_ORDER = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const DAY_FULL_LABELS: Record<string, string> = {
  T2: "Thứ Hai",
  T3: "Thứ Ba",
  T4: "Thứ Tư",
  T5: "Thứ Năm",
  T6: "Thứ Sáu",
  T7: "Thứ Bảy",
  CN: "Chủ Nhật",
};

const TIME_SLOTS = [
  "Sáng (06h-12h)",
  "Chiều (12h-18h)",
  "Tối (18h-22h)",
  "Đêm (22h-02h)",
  "Rạng sáng (02h-06h)",
];

const TIME_SLOT_SHORT_LABELS: Record<string, string> = {
  "Sáng (06h-12h)": "Sáng (06-12h)",
  "Chiều (12h-18h)": "Chiều (12-18h)",
  "Tối (18h-22h)": "Tối (18-22h)",
  "Đêm (22h-02h)": "Đêm (22-02h)",
  "Rạng sáng (02h-06h)": "R.sáng (02-06h)",
};

export function InstructorActivityHeatmap({
  heatmap,
  loading = false,
}: InstructorActivityHeatmapProps) {
  const { maxCount, peakCell, cellLookup } = useMemo(() => {
    let max = 0;
    let peak: HeatmapCell | null = null;
    const lookup = new Map<string, HeatmapCell>();

    for (const cell of heatmap) {
      const key = `${cell.day}_${cell.timeSlot}`;
      lookup.set(key, cell);
      if (cell.count > max) {
        max = cell.count;
      }
      if (cell.isPeak) {
        peak = cell;
      }
    }

    return { maxCount: max, peakCell: peak, cellLookup: lookup };
  }, [heatmap]);

  const getCellIntensityStyle = (count: number, isPeak: boolean) => {
    if (count === 0 || maxCount === 0) {
      return "bg-muted/40 text-muted-foreground/60 border-border/40";
    }
    const ratio = count / maxCount;
    if (isPeak) {
      return "bg-primary text-primary-foreground font-semibold border-primary ring-2 ring-primary/25";
    }
    if (ratio >= 0.75) {
      return "bg-primary/80 text-primary-foreground font-semibold border-primary/90";
    }
    if (ratio >= 0.45) {
      return "bg-primary/45 text-foreground font-medium border-primary/50";
    }
    if (ratio >= 0.2) {
      return "bg-primary/25 text-foreground border-primary/30";
    }
    return "bg-primary/10 text-muted-foreground border-primary/20";
  };

  return (
    <div className="space-y-4 pt-1">
      {/* Header và tóm tắt giờ cao điểm */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-foreground">Mật độ khung giờ học tập</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Thời điểm học viên tương tác nhiều nhất trong tuần.
          </p>
        </div>

        {loading ? (
          <Skeleton shape="xl" className="h-8 w-52" aria-hidden="true" />
        ) : peakCell && peakCell.count > 0 ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container-low border border-border/70 text-xs text-muted-foreground tabular-nums">
            <Star className="size-3.5 fill-primary text-primary shrink-0" aria-hidden="true" />
            <span>
              Cao điểm:{" "}
              <strong className="text-foreground font-semibold">
                {DAY_FULL_LABELS[peakCell.day] || peakCell.day} · {peakCell.timeSlot}
              </strong>{" "}
              ({peakCell.count} học viên)
            </span>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-container-low border border-border/70 text-xs text-muted-foreground">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>Chưa ghi nhận thời điểm cao điểm</span>
          </div>
        )}
      </div>

      {/* Ma trận sơ đồ nhiệt (7 ngày x 5 khung giờ) */}
      <div className="overflow-x-auto">
        <div className="min-w-155">
          <div className="grid grid-cols-6 gap-2 text-center text-xs font-medium text-muted-foreground pb-2 border-b border-border/70">
            <div className="text-left pl-2 flex items-center gap-1">
              <Calendar className="size-3.5" aria-hidden="true" />
              <span>Thứ</span>
            </div>
            {TIME_SLOTS.map((slot) => (
              <div key={slot} className="truncate">
                {TIME_SLOT_SHORT_LABELS[slot] || slot}
              </div>
            ))}
          </div>

          <div className="space-y-1.5 pt-2">
            {DAYS_ORDER.map((day) => {
              return (
                <div key={day} className="grid grid-cols-6 gap-2 items-center">
                  <div className="text-xs font-semibold text-foreground pl-2 flex items-center gap-1.5">
                    <span className="w-6 tabular-nums">{day}</span>
                    <span className="hidden sm:inline text-xs font-normal text-muted-foreground">
                      ({DAY_FULL_LABELS[day]})
                    </span>
                  </div>

                  {TIME_SLOTS.map((slot) => {
                    const cell = cellLookup.get(`${day}_${slot}`);
                    const count = cell ? cell.count : 0;
                    const isPeak = Boolean(cell?.isPeak);

                    return (
                      <div
                        key={`${day}_${slot}`}
                        title={`${DAY_FULL_LABELS[day] || day}, ${slot}: ${count} học viên học bài`}
                        className={cn(
                          "h-9 rounded-lg border flex items-center justify-center transition cursor-default select-none",
                          getCellIntensityStyle(count, isPeak),
                        )}
                      >
                        {loading ? (
                          <Skeleton className="h-3.5 w-6" aria-hidden="true" />
                        ) : count > 0 ? (
                          <span className="text-xs tabular-nums font-semibold flex items-center gap-1 animate-fade-in">
                            {count}
                            {isPeak && (
                              <Star className="size-2.5 fill-current" aria-hidden="true" />
                            )}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chú thích dải màu */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border/70 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span>Mức độ hoạt động:</span>
          <div className="flex items-center gap-1">
            <span>Thấp</span>
            <span className="size-3.5 rounded-sm bg-muted/40 border border-border/40 inline-block" />
            <span className="size-3.5 rounded-sm bg-primary/20 border border-primary/30 inline-block" />
            <span className="size-3.5 rounded-sm bg-primary/50 border border-primary/60 inline-block" />
            <span className="size-3.5 rounded-sm bg-primary border border-primary inline-block" />
            <span>Cao điểm</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Star className="size-3 text-primary fill-primary shrink-0" aria-hidden="true" />
          <span>Khung giờ học tập đông nhất</span>
        </div>
      </div>
    </div>
  );
}
