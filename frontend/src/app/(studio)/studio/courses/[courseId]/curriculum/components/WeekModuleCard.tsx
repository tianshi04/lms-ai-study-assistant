"use client";

import { GripVertical, Pencil, Trash2, Plus } from "lucide-react";
import {
  type WeekModule,
  type Lesson,
  type LearningItem,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import { LessonCard } from "./LessonCard";
import { ButtonPrimitive } from "@/components/ui/Button";

interface WeekModuleCardProps {
  week: WeekModule;
  courseId: string;
  index: number;
  isInstructorOrAdmin: boolean;
  isPublished?: boolean;
  revisionsByItemId?: Record<string, LearningItemRevision>;
  onCancelRevision?: (revisionId: string) => void;
  activeDraggingWeekId: string | null;
  activeDraggingLessonId: string | null;
  activeDraggingItemId: string | null;
  onWeekPointerDown: (e: React.PointerEvent<HTMLDivElement>, weekId: string, index: number) => void;
  onWeekPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onWeekPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onLessonPointerDown: (
    e: React.PointerEvent<HTMLDivElement>,
    weekId: string,
    lessonId: string,
    index: number,
  ) => void;
  onLessonPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onLessonPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onItemPointerDown: (
    e: React.PointerEvent<HTMLDivElement>,
    lessonId: string,
    itemId: string,
    index: number,
  ) => void;
  onItemPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onItemPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onEditWeek: (week: WeekModule) => void;
  onDeleteWeek: (weekId: string, weekTitle: string) => void;
  onAddLesson: (weekId: string) => void;
  onEditLesson: (lesson: Lesson) => void;
  onDeleteLesson: (lessonId: string, lessonTitle: string) => void;
  onAddItem: (lessonId: string) => void;
  onEditItem: (item: LearningItem) => void;
  onDeleteItem: (itemId: string, itemTitle: string) => void;
}

export function WeekModuleCard({
  week,
  courseId,
  index,
  isInstructorOrAdmin,
  isPublished = false,
  revisionsByItemId,
  onCancelRevision,
  activeDraggingWeekId,
  activeDraggingLessonId,
  activeDraggingItemId,
  onWeekPointerDown,
  onWeekPointerMove,
  onWeekPointerUp,
  onLessonPointerDown,
  onLessonPointerMove,
  onLessonPointerUp,
  onItemPointerDown,
  onItemPointerMove,
  onItemPointerUp,
  onEditWeek,
  onDeleteWeek,
  onAddLesson,
  onEditLesson,
  onDeleteLesson,
  onAddItem,
  onEditItem,
  onDeleteItem,
}: WeekModuleCardProps) {
  return (
    <div
      data-week-id={week.id}
      style={{ touchAction: "none" }}
      className={`bg-card rounded-2xl border ${
        activeDraggingWeekId === week.id
          ? "border-primary shadow-lg opacity-100 scale-[1.003]"
          : "border-border/80"
      } transition-shadow overflow-hidden`}
    >
      {/* Week Module Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-border/60">
        <div className="flex items-center gap-2.5 min-w-0">
          {isInstructorOrAdmin && !isPublished && (
            <div
              onPointerDown={(e) => onWeekPointerDown(e, week.id, index)}
              onPointerMove={onWeekPointerMove}
              onPointerUp={onWeekPointerUp}
              onPointerCancel={onWeekPointerUp}
              className="p-1 -ml-1 text-muted-foreground/60 hover:text-foreground cursor-grab active:cursor-grabbing select-none rounded-md hover:bg-muted/60 transition-colors shrink-0"
              title={"Kéo thả để sắp xếp tuần học"}
            >
              <GripVertical className="size-4" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-primary shrink-0">
                {"Tuần"} {week.weekNumber}
              </span>
              <span className="text-border" aria-hidden="true">
                ·
              </span>
              <h3 className="text-sm font-bold text-foreground truncate">{week.title}</h3>
            </div>
            {week.summary && (
              <p className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{week.summary}</p>
            )}
          </div>
        </div>

        {isInstructorOrAdmin && !isPublished && (
          <div className="flex items-center gap-1 shrink-0">
            <ButtonPrimitive
              type="button"
              onClick={() => onEditWeek(week)}
              title="Sửa tuần học"
              aria-label="Sửa tuần học"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </ButtonPrimitive>

            <ButtonPrimitive
              type="button"
              onClick={() => onDeleteWeek(week.id, week.title)}
              title="Xóa tuần học"
              aria-label="Xóa tuần học"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </ButtonPrimitive>
          </div>
        )}
      </div>

      {/* Lessons List under this Week */}
      <div className="p-4 space-y-3">
        {week.lessons && week.lessons.length > 0 ? (
          <div data-lessons-container className="space-y-3 relative">
            {week.lessons.map((lesson, lIdx) => (
              <LessonCard
                key={lesson.id}
                lesson={lesson}
                courseId={courseId}
                weekId={week.id}
                index={lIdx}
                isInstructorOrAdmin={isInstructorOrAdmin}
                isPublished={isPublished}
                revisionsByItemId={revisionsByItemId}
                onCancelRevision={onCancelRevision}
                activeDraggingLessonId={activeDraggingLessonId}
                activeDraggingItemId={activeDraggingItemId}
                onLessonPointerDown={onLessonPointerDown}
                onLessonPointerMove={onLessonPointerMove}
                onLessonPointerUp={onLessonPointerUp}
                onItemPointerDown={onItemPointerDown}
                onItemPointerMove={onItemPointerMove}
                onItemPointerUp={onItemPointerUp}
                onEditLesson={onEditLesson}
                onDeleteLesson={onDeleteLesson}
                onAddItem={onAddItem}
                onEditItem={onEditItem}
                onDeleteItem={onDeleteItem}
              />
            ))}
          </div>
        ) : (
          (!isInstructorOrAdmin || isPublished) && (
            <p className="py-4 text-center text-xs text-muted-foreground">
              {"Chưa có bài học nào trong tuần"} {week.weekNumber}
            </p>
          )
        )}

        {isInstructorOrAdmin && !isPublished && (
          <ButtonPrimitive
            type="button"
            onClick={() => onAddLesson(week.id)}
            className="w-full rounded-xl border border-dashed border-border/70 bg-transparent hover:border-primary/40 hover:bg-primary/5 px-4 py-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{"Thêm bài học"}</span>
          </ButtonPrimitive>
        )}
      </div>
    </div>
  );
}
