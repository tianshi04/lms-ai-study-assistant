"use client";

import React from "react";
import { ArrowRight, ChevronRight, Info } from "lucide-react";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/utils";
import { PACING_CRITERIA_EXPLANATION } from "../utils/pacing";

interface InstructorPacingCohortsCardProps {
  totalStudents: number;
  aheadCount: number;
  aheadPercent: number;
  onTrackCount: number;
  onTrackPercent: number;
  behindCount: number;
  behindPercent: number;
  onOpenModal: (category?: "ALL" | "AHEAD" | "ON_TRACK" | "BEHIND") => void;
  loading?: boolean;
}

export function InstructorPacingCohortsCard({
  totalStudents,
  aheadCount,
  aheadPercent,
  onTrackCount,
  onTrackPercent,
  behindCount,
  behindPercent,
  onOpenModal,
  loading = false,
}: InstructorPacingCohortsCardProps) {
  return (
    <section className="p-5 rounded-2xl bg-card border border-border/80 space-y-4">
      {/* Header Khối Nhịp Độ */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-semibold text-foreground">Nhịp độ học tập toàn hệ thống</h2>
          {loading ? (
            <Skeleton className="h-4 w-20" aria-hidden="true" />
          ) : (
            <span className="text-xs text-muted-foreground tabular-nums animate-fade-in">
              · {totalStudents} học viên
            </span>
          )}
          <Tooltip
            side="bottom"
            content={
              <div className="max-w-xs space-y-1.5 py-0.5 text-xs leading-relaxed">
                <p className="font-semibold">Tiêu chí phân loại nhịp độ</p>
                <p>
                  <strong>Vượt tiến độ:</strong> {PACING_CRITERIA_EXPLANATION.ahead}
                </p>
                <p>
                  <strong>Đúng tiến độ:</strong> {PACING_CRITERIA_EXPLANATION.onTrack}
                </p>
                <p>
                  <strong>Cần hỗ trợ:</strong> {PACING_CRITERIA_EXPLANATION.behind}
                </p>
              </div>
            }
          >
            <ButtonPrimitive
              type="button"
              aria-label="Xem tiêu chí phân loại nhịp độ học tập"
              className="inline-flex items-center justify-center size-6 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="size-3.5" aria-hidden="true" />
            </ButtonPrimitive>
          </Tooltip>
        </div>

        <Button
          type="button"
          variant="outlined"
          size="sm"
          onClick={() => onOpenModal("ALL")}
          className="gap-1.5 shrink-0 h-8"
        >
          <span>Danh sách &amp; Nhắc nhở</span>
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      {/* 1. Thanh Phân Phối Tỷ Trọng Liền Mạch */}
      <div className="w-full h-2.5 rounded-full bg-muted/70 p-0.5 flex gap-1 overflow-hidden">
        {loading ? (
          <Skeleton shape="full" className="size-full" aria-hidden="true" />
        ) : (
          <>
            {aheadPercent > 0 && (
              <ButtonPrimitive
                type="button"
                style={{ width: `${aheadPercent}%` }}
                className="h-full rounded-full bg-success transition-[width,opacity] duration-500 hover:opacity-85 cursor-pointer border-0 p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={`Vượt tiến độ: ${aheadCount} học viên (${aheadPercent}%)`}
                aria-label={`Vượt tiến độ: ${aheadCount} học viên`}
                onClick={() => onOpenModal("AHEAD")}
              />
            )}
            {onTrackPercent > 0 && (
              <ButtonPrimitive
                type="button"
                style={{ width: `${onTrackPercent}%` }}
                className="h-full rounded-full bg-primary transition-[width,opacity] duration-500 hover:opacity-85 cursor-pointer border-0 p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={`Đúng tiến độ: ${onTrackCount} học viên (${onTrackPercent}%)`}
                aria-label={`Đúng tiến độ: ${onTrackCount} học viên`}
                onClick={() => onOpenModal("ON_TRACK")}
              />
            )}
            {behindPercent > 0 && (
              <ButtonPrimitive
                type="button"
                style={{ width: `${behindPercent}%` }}
                className="h-full rounded-full bg-warning transition-[width,opacity] duration-500 hover:opacity-85 cursor-pointer border-0 p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={`Cần hỗ trợ: ${behindCount} học viên (${behindPercent}%)`}
                aria-label={`Cần hỗ trợ: ${behindCount} học viên`}
                onClick={() => onOpenModal("BEHIND")}
              />
            )}
          </>
        )}
      </div>

      {/* 2. Bộ 3 Phân Nhóm Tương Tác Phẳng (Không lồng card) */}
      <div className="grid grid-cols-1 md:grid-cols-3 rounded-xl border border-border/70 divide-y md:divide-y-0 md:divide-x divide-border/70 overflow-hidden bg-surface-container-low/40">
        {/* Vượt tiến độ */}
        <ButtonPrimitive
          type="button"
          onClick={() => onOpenModal("AHEAD")}
          className="p-3.5 hover:bg-muted/50 transition-colors cursor-pointer text-left w-full flex flex-col justify-between gap-2 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span className="size-2 rounded-full bg-success shrink-0" aria-hidden="true" />
              Vượt tiến độ
            </span>
            <ChevronRight
              className="size-3.5 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0"
              aria-hidden="true"
            />
          </div>
          <div className="min-h-7 flex items-baseline gap-1.5 tabular-nums">
            {loading ? (
              <>
                <Skeleton className="h-6 w-10" aria-hidden="true" />
                <Skeleton className="h-4 w-8 ml-auto" aria-hidden="true" />
              </>
            ) : (
              <>
                <span className="text-xl font-bold text-foreground animate-fade-in">
                  {aheadCount}
                </span>
                <span className="text-xs text-muted-foreground animate-fade-in">học viên</span>
                <span className="text-xs font-medium text-success ml-auto animate-fade-in">
                  {aheadPercent}%
                </span>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            Hoàn thành bài học sớm hơn lộ trình đề xuất.
          </p>
        </ButtonPrimitive>

        {/* Đúng tiến độ */}
        <ButtonPrimitive
          type="button"
          onClick={() => onOpenModal("ON_TRACK")}
          className="p-3.5 hover:bg-muted/50 transition-colors cursor-pointer text-left w-full flex flex-col justify-between gap-2 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span className="size-2 rounded-full bg-primary shrink-0" aria-hidden="true" />
              Đúng tiến độ
            </span>
            <ChevronRight
              className="size-3.5 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0"
              aria-hidden="true"
            />
          </div>
          <div className="min-h-7 flex items-baseline gap-1.5 tabular-nums">
            {loading ? (
              <>
                <Skeleton className="h-6 w-10" aria-hidden="true" />
                <Skeleton className="h-4 w-8 ml-auto" aria-hidden="true" />
              </>
            ) : (
              <>
                <span className="text-xl font-bold text-foreground animate-fade-in">
                  {onTrackCount}
                </span>
                <span className="text-xs text-muted-foreground animate-fade-in">học viên</span>
                <span className="text-xs font-medium text-primary ml-auto animate-fade-in">
                  {onTrackPercent}%
                </span>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            Bám sát lịch học hàng tuần và nộp bài đúng hạn.
          </p>
        </ButtonPrimitive>

        {/* Cần hỗ trợ */}
        <ButtonPrimitive
          type="button"
          onClick={() => onOpenModal("BEHIND")}
          className="p-3.5 hover:bg-muted/50 transition-colors cursor-pointer text-left w-full flex flex-col justify-between gap-2 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span
                className={cn(
                  "size-2 rounded-full shrink-0",
                  behindCount > 0 ? "bg-warning" : "bg-muted-foreground/40",
                )}
                aria-hidden="true"
              />
              Cần hỗ trợ
            </span>
            <ChevronRight
              className="size-3.5 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition shrink-0"
              aria-hidden="true"
            />
          </div>
          <div className="min-h-7 flex items-baseline gap-1.5 tabular-nums">
            {loading ? (
              <>
                <Skeleton className="h-6 w-10" aria-hidden="true" />
                <Skeleton className="h-4 w-8 ml-auto" aria-hidden="true" />
              </>
            ) : (
              <>
                <span className="text-xl font-bold text-foreground animate-fade-in">
                  {behindCount}
                </span>
                <span className="text-xs text-muted-foreground animate-fade-in">học viên</span>
                <span
                  className={cn(
                    "text-xs font-medium ml-auto animate-fade-in",
                    behindCount > 0 ? "text-warning-text" : "text-muted-foreground",
                  )}
                >
                  {behindPercent}%
                </span>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
            Vắng mặt ≥ 7 ngày, chậm lộ trình hoặc quá hạn bài đánh giá.
          </p>
        </ButtonPrimitive>
      </div>
    </section>
  );
}
