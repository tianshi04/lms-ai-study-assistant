"use client";

import Link from "next/link";
import {
  BookOpen,
  Clock,
  Code2,
  Eye,
  FileEdit,
  GripVertical,
  HelpCircle,
  Pencil,
  PlayCircle,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  ItemType,
  LearningItemRevisionStatus,
  type LearningItem,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import { Badge } from "@/components/ui/Badge";
import { ButtonPrimitive } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

interface LearningItemRowProps {
  item: LearningItem;
  courseId: string;
  lessonId: string;
  index: number;
  isInstructorOrAdmin: boolean;
  isPublished?: boolean;
  revision?: LearningItemRevision;
  onCancelRevision?: (revisionId: string) => void;
  activeDraggingItemId: string | null;
  onPointerDown: (
    e: React.PointerEvent<HTMLDivElement>,
    lessonId: string,
    itemId: string,
    index: number,
  ) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onEdit: (item: LearningItem) => void;
  onDelete: (itemId: string, itemTitle: string) => void;
}

export function LearningItemRow({
  item,
  courseId,
  lessonId,
  index,
  isInstructorOrAdmin,
  isPublished = false,
  revision,
  onCancelRevision,
  activeDraggingItemId,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onEdit,
  onDelete,
}: LearningItemRowProps) {
  const typeMeta =
    item.type === ItemType.VIDEO
      ? { icon: PlayCircle, label: "Video", tone: "text-primary" }
      : item.type === ItemType.READING
        ? { icon: BookOpen, label: "Bài đọc", tone: "text-success" }
        : item.type === ItemType.AUTO_GRADED_LAB
          ? { icon: Code2, label: "Lab", tone: "text-primary" }
          : item.type === ItemType.PEER_REVIEW
            ? { icon: FileEdit, label: "Tự luận", tone: "text-primary" }
            : { icon: HelpCircle, label: "Kiểm tra", tone: "text-warning-text" };
  const TypeIcon = typeMeta.icon;

  return (
    <div
      data-item-id={item.id}
      style={{ touchAction: "none" }}
      className={cn(
        "group flex items-center justify-between gap-3 px-3 py-2.5 bg-card text-xs transition-colors",
        activeDraggingItemId === item.id
          ? "ring-1 ring-primary shadow-md rounded-xl relative z-10"
          : "hover:bg-muted/30",
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {isInstructorOrAdmin && !isPublished && (
          <div
            onPointerDown={(e) => onPointerDown(e, lessonId, item.id, index)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="p-0.5 -ml-0.5 text-muted-foreground/50 hover:text-foreground cursor-grab active:cursor-grabbing select-none rounded hover:bg-muted transition-colors shrink-0"
            title={"Kéo lên/xuống để sắp xếp thứ tự"}
          >
            <GripVertical className="size-3.5" aria-hidden="true" />
          </div>
        )}
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs font-medium shrink-0",
            typeMeta.tone,
          )}
        >
          <TypeIcon className="size-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">{typeMeta.label}</span>
        </span>
        <span className="text-border hidden sm:inline" aria-hidden="true">
          ·
        </span>
        <span className="font-medium text-foreground truncate">{item.title}</span>
        {revision?.status === LearningItemRevisionStatus.PENDING_REVIEW && (
          <span className="inline-flex items-center gap-1 shrink-0">
            <Badge variant="warning" size="sm">
              <Clock className="size-3 mr-1" aria-hidden="true" />
              {"Chờ duyệt cập nhật"}
            </Badge>
            {onCancelRevision && (
              <ButtonPrimitive
                type="button"
                onClick={() => onCancelRevision(revision.id)}
                className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                title={"Hủy đề xuất cập nhật này"}
                aria-label={"Hủy đề xuất cập nhật này"}
              >
                <XCircle className="size-3.5" aria-hidden="true" />
              </ButtonPrimitive>
            )}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <span className="text-xs text-muted-foreground tabular-nums mr-1.5">
          {item.estimatedMinutes} {"phút"}
        </span>

        <Link
          href={`/learn/${courseId}?itemId=${item.id}&preview=true`}
          target="_blank"
          className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
          title={"Xem trước nội dung trong Trình phát bài học"}
          aria-label={"Xem trước nội dung trong Trình phát bài học"}
        >
          <Eye className="size-3.5" aria-hidden="true" />
        </Link>

        {isInstructorOrAdmin && (
          <>
            <ButtonPrimitive
              type="button"
              onClick={() => onEdit(item)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title={isPublished ? "Đề xuất sửa nội dung học liệu" : "Sửa nội dung học liệu"}
              aria-label={isPublished ? "Đề xuất sửa nội dung học liệu" : "Sửa nội dung học liệu"}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </ButtonPrimitive>
            {!isPublished && (
              <ButtonPrimitive
                type="button"
                onClick={() => onDelete(item.id, item.title)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={"Xóa học liệu"}
                aria-label={"Xóa học liệu"}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </ButtonPrimitive>
            )}
          </>
        )}
      </div>
    </div>
  );
}
