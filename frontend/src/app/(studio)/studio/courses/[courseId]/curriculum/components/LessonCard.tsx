"use client";

import { FileText, GripVertical, Pencil, Trash2, Plus } from "lucide-react";
import {
  type Lesson,
  type LearningItem,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import { LearningItemRow } from "./LearningItemRow";
import { ButtonPrimitive } from "@/components/ui/Button";

interface LessonCardProps {
  lesson: Lesson;
  courseId: string;
  weekId: string;
  index: number;
  isInstructorOrAdmin: boolean;
  isPublished?: boolean;
  revisionsByItemId?: Record<string, LearningItemRevision>;
  onCancelRevision?: (revisionId: string) => void;
  activeDraggingLessonId: string | null;
  activeDraggingItemId: string | null;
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
  onEditLesson: (lesson: Lesson) => void;
  onDeleteLesson: (lessonId: string, lessonTitle: string) => void;
  onAddItem: (lessonId: string) => void;
  onEditItem: (item: LearningItem) => void;
  onDeleteItem: (itemId: string, itemTitle: string) => void;
}

export function LessonCard({
  lesson,
  courseId,
  weekId,
  index,
  isInstructorOrAdmin,
  isPublished = false,
  revisionsByItemId,
  onCancelRevision,
  activeDraggingLessonId,
  activeDraggingItemId,
  onLessonPointerDown,
  onLessonPointerMove,
  onLessonPointerUp,
  onItemPointerDown,
  onItemPointerMove,
  onItemPointerUp,
  onEditLesson,
  onDeleteLesson,
  onAddItem,
  onEditItem,
  onDeleteItem,
}: LessonCardProps) {
  const totalMinutes =
    lesson.items && lesson.items.length > 0
      ? lesson.items.reduce((sum, item) => sum + (item.estimatedMinutes || 0), 0)
      : lesson.estimatedMinutes;

  return (
    <div
      data-lesson-id={lesson.id}
      style={{ touchAction: "none" }}
      className={`rounded-xl p-3.5 space-y-2.5 transition-shadow ${
        activeDraggingLessonId === lesson.id
          ? "bg-muted/60 ring-1 ring-primary shadow-md opacity-100 scale-[1.003]"
          : "bg-muted/35"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isInstructorOrAdmin && !isPublished && (
            <div
              onPointerDown={(e) => onLessonPointerDown(e, weekId, lesson.id, index)}
              onPointerMove={onLessonPointerMove}
              onPointerUp={onLessonPointerUp}
              onPointerCancel={onLessonPointerUp}
              className="p-0.5 -ml-0.5 text-muted-foreground/60 hover:text-foreground cursor-grab active:cursor-grabbing select-none rounded hover:bg-muted transition-colors shrink-0"
              title={"Kéo thả để sắp xếp bài học"}
            >
              <GripVertical className="size-3.5" aria-hidden="true" />
            </div>
          )}
          <FileText className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="font-semibold text-sm text-foreground truncate">{lesson.title}</span>
          <span className="text-xs text-muted-foreground tabular-nums shrink-0">
            · {totalMinutes} {"phút"}
          </span>
        </div>

        {isInstructorOrAdmin && !isPublished && (
          <div className="flex items-center gap-0.5 shrink-0">
            <ButtonPrimitive
              type="button"
              onClick={() => onEditLesson(lesson)}
              title="Sửa bài học"
              aria-label="Sửa bài học"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-card/80 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </ButtonPrimitive>

            <ButtonPrimitive
              type="button"
              onClick={() => onDeleteLesson(lesson.id, lesson.title)}
              title="Xóa bài học"
              aria-label="Xóa bài học"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
            </ButtonPrimitive>
          </div>
        )}
      </div>

      {/* Learning Items under this Lesson */}
      {lesson.items && lesson.items.length > 0 ? (
        <div
          data-items-container
          className="bg-card rounded-xl border border-border/60 divide-y divide-border/50 overflow-hidden relative"
        >
          {lesson.items.map((item, iIdx) => (
            <LearningItemRow
              key={item.id}
              item={item}
              courseId={courseId}
              lessonId={lesson.id}
              index={iIdx}
              isInstructorOrAdmin={isInstructorOrAdmin}
              isPublished={isPublished}
              revision={revisionsByItemId?.[item.id]}
              onCancelRevision={onCancelRevision}
              activeDraggingItemId={activeDraggingItemId}
              onPointerDown={onItemPointerDown}
              onPointerMove={onItemPointerMove}
              onPointerUp={onItemPointerUp}
              onEdit={onEditItem}
              onDelete={onDeleteItem}
            />
          ))}
        </div>
      ) : (
        (!isInstructorOrAdmin || isPublished) && (
          <p className="text-xs text-muted-foreground pl-5">{"Chưa có nội dung học liệu"}</p>
        )
      )}

      {isInstructorOrAdmin && !isPublished && (
        <ButtonPrimitive
          type="button"
          onClick={() => onAddItem(lesson.id)}
          className="w-full rounded-xl border border-dashed border-border/70 bg-transparent hover:border-primary/40 hover:bg-primary/5 px-3 py-2 flex items-center justify-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>{"Thêm học liệu"}</span>
        </ButtonPrimitive>
      )}
    </div>
  );
}
