"use client";

import { memo, useMemo } from "react";
import { ChevronDown, ChevronUp, Lock, Menu } from "lucide-react";
import type { Course, LearningItem } from "@/gen/catalog/v1/catalog_pb";
import type { LearningProgress } from "@/gen/learning/v1/learning_pb";
import { Button } from "@/components/ui/Button";

interface CourseSyllabusMiniRailProps {
  course: Course;
  progress: LearningProgress | null;
  activeWeekIndex: number;
  prevItem: LearningItem | null;
  nextItem: LearningItem | null;
  isWeekUnlocked: (weekIndex: number) => boolean;
  onOpenSidebar: () => void;
  onSelectWeek: (weekId: string) => void;
  onPrevLesson: () => void;
  onNextLesson: () => void;
}

export const CourseSyllabusMiniRail = memo(function CourseSyllabusMiniRail({
  course,
  progress,
  activeWeekIndex,
  prevItem,
  nextItem,
  isWeekUnlocked,
  onOpenSidebar,
  onSelectWeek,
  onPrevLesson,
  onNextLesson,
}: CourseSyllabusMiniRailProps) {
  const completedSet = useMemo(
    () => new Set(progress?.completedItemIds ?? []),
    [progress?.completedItemIds],
  );

  const weekSummaries = useMemo(() => {
    let totalAll = 0;
    let doneAll = 0;

    const weeks = course.weekModules.map((wm, idx) => {
      let total = 0;
      let done = 0;
      for (const lesson of wm.lessons) {
        for (const item of lesson.items) {
          total += 1;
          if (completedSet.has(item.id)) {
            done += 1;
          }
        }
      }
      totalAll += total;
      doneAll += done;
      return {
        id: wm.id,
        index: idx,
        title: wm.title,
        total,
        done,
        isCompleted: total > 0 && done === total,
      };
    });

    const overallPercent = totalAll > 0 ? Math.round((doneAll / totalAll) * 100) : 0;
    return { weeks, overallPercent };
  }, [course.weekModules, completedSet]);

  return (
    <div className="hidden lg:flex flex-col items-center justify-between size-full py-2.5 px-1.5 gap-2">
      {/* Top: Expand Syllabus + Course Progress Percentage */}
      <div className="flex flex-col items-center gap-2 shrink-0 w-full pb-2 border-b border-outline-variant/30">
        <Button
          type="button"
          variant="text"
          iconOnly
          onClick={onOpenSidebar}
          className="size-10 rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
          title="Mở Lộ trình Bài học"
          aria-label="Mở Lộ trình Bài học"
        >
          <Menu className="size-5" aria-hidden="true" />
        </Button>

        <div
          role="status"
          className="px-1.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-bold tabular-nums select-none"
          title={`Tiến độ khóa học: ${weekSummaries.overallPercent}%`}
          aria-label={`Tiến độ khóa học ${weekSummaries.overallPercent} phần trăm`}
        >
          {weekSummaries.overallPercent}%
        </div>
      </div>

      {/* Middle: Scrollable Week / Module Quick-Jump Pills */}
      <nav
        aria-label="Chuyển nhanh theo tuần học"
        className="flex-1 min-h-0 w-full overflow-y-auto flex flex-col items-center gap-1.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {weekSummaries.weeks.map((week) => {
          const unlocked = isWeekUnlocked(week.index);
          const isActive = week.index === activeWeekIndex;
          const label = `Tuần ${week.index + 1}: ${week.title} (${week.done}/${week.total} bài)${
            unlocked ? "" : " — Chưa mở khóa"
          }`;

          return (
            <Button
              key={week.id}
              type="button"
              variant="text"
              iconOnly
              disabled={!unlocked}
              onClick={() => onSelectWeek(week.id)}
              title={label}
              aria-label={label}
              aria-current={isActive ? "step" : undefined}
              className={`w-9 h-9 rounded-2xl text-xs font-semibold shrink-0 transition-colors ${
                isActive
                  ? "bg-primary text-primary-foreground hover:bg-primary-hover shadow-xs"
                  : !unlocked
                    ? "bg-surface-container-low text-on-surface-variant/45 opacity-60 cursor-not-allowed"
                    : week.isCompleted
                      ? "bg-success/15 text-success border border-success/30 hover:bg-success/20"
                      : "bg-surface-container-high/70 text-on-surface-variant hover:bg-primary/10 hover:text-primary"
              }`}
            >
              {!unlocked ? (
                <Lock className="size-3.5" aria-hidden="true" />
              ) : (
                <span>T{week.index + 1}</span>
              )}
            </Button>
          );
        })}
      </nav>

      {/* Bottom: Quick Prev / Next Lesson Navigation */}
      <div className="flex flex-col items-center gap-1 pt-2 border-t border-outline-variant/30 w-full shrink-0">
        <Button
          type="button"
          variant="text"
          iconOnly
          disabled={!prevItem}
          onClick={onPrevLesson}
          className="size-9 rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-35"
          title={prevItem ? `Bài trước: ${prevItem.title}` : "Đây là bài đầu tiên"}
          aria-label={prevItem ? `Chuyển về bài trước: ${prevItem.title}` : "Đây là bài đầu tiên"}
        >
          <ChevronUp className="size-4" aria-hidden="true" />
        </Button>

        <Button
          type="button"
          variant="text"
          iconOnly
          disabled={!nextItem}
          onClick={onNextLesson}
          className="size-9 rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface disabled:opacity-35"
          title={nextItem ? `Bài tiếp theo: ${nextItem.title}` : "Đây là bài cuối cùng"}
          aria-label={
            nextItem ? `Chuyển sang bài tiếp theo: ${nextItem.title}` : "Đây là bài cuối cùng"
          }
        >
          <ChevronDown className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
});
