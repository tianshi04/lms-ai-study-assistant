"use client";

import Link from "next/link";
import { Clock, Eye, Pencil, Trash2, XCircle } from "lucide-react";
import {
  ItemType,
  LearningItemRevisionStatus,
  type LearningItem,
  type LearningItemRevision,
} from "@/gen/catalog/v1/catalog_pb";
import { Badge } from "@/components/ui/Badge";
import { IconButton } from "@/components/ui/IconButton";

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
  return (
    <div
      data-item-id={item.id}
      style={{ touchAction: "none" }}
      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-card border ${
        activeDraggingItemId === item.id
          ? "border-primary shadow-lg opacity-100 scale-[1.005]"
          : "border-border hover:border-input"
      } text-xs shadow-2xs transition-shadow`}
    >
      <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1 flex-wrap">
        {isInstructorOrAdmin && !isPublished && (
          <div
            onPointerDown={(e) => onPointerDown(e, lessonId, item.id, index)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="flex items-center border-r border-border pr-2 mr-1 cursor-grab active:cursor-grabbing select-none p-1 hover:bg-muted rounded shrink-0"
            title={"Kéo lên/xuống để sắp xếp thứ tự"}
          >
            <span className="text-muted-foreground hover:text-foreground text-xs font-bold select-none">
              ⋮⋮
            </span>
          </div>
        )}
        {item.type === ItemType.VIDEO ? (
          <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold text-[10px] shrink-0">
            VIDEO
          </span>
        ) : item.type === ItemType.READING ? (
          <span className="px-2 py-0.5 rounded bg-success/10 text-success font-bold text-[10px] shrink-0">
            READING
          </span>
        ) : item.type === ItemType.AUTO_GRADED_LAB ? (
          <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold text-[10px] shrink-0">
            LAB
          </span>
        ) : item.type === ItemType.PEER_REVIEW ? (
          <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-bold text-[10px] shrink-0">
            TỰ LUẬN
          </span>
        ) : (
          <span className="px-2 py-0.5 rounded bg-warning/10 text-warning-text font-bold text-[10px] shrink-0">
            QUIZ
          </span>
        )}
        <span className="font-semibold text-foreground min-w-0 break-words">{item.title}</span>
        {revision?.status === LearningItemRevisionStatus.PENDING_REVIEW && (
          <span className="inline-flex items-center gap-1">
            <Badge variant="warning" size="sm">
              <Clock className="w-3 h-3 mr-1" aria-hidden="true" />
              {"Chờ duyệt cập nhật"}
            </Badge>
            {onCancelRevision && (
              <IconButton
                variant="standard"
                size="xs"
                onClick={() => onCancelRevision(revision.id)}
                className="text-muted-foreground hover:text-destructive"
                title={"Hủy đề xuất cập nhật này"}
                aria-label={"Hủy đề xuất cập nhật này"}
              >
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </IconButton>
            )}
          </span>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 shrink-0">
        <span className="text-[10px] text-muted-foreground font-mono">
          {item.estimatedMinutes} {"phút"}
        </span>

        <Link
          href={`/learn/${courseId}?itemId=${item.id}&preview=true`}
          target="_blank"
          className="p-1 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded transition-colors"
          title={"Xem trước nội dung trong Trình phát bài học"}
          aria-label={"Xem trước nội dung trong Trình phát bài học"}
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>

        {isInstructorOrAdmin && (
          <>
            <IconButton
              variant="standard"
              size="xs"
              onClick={() => onEdit(item)}
              className="text-muted-foreground hover:text-primary hover:bg-muted"
              title={isPublished ? "Đề xuất sửa nội dung học liệu" : "Sửa nội dung học liệu"}
              aria-label={isPublished ? "Đề xuất sửa nội dung học liệu" : "Sửa nội dung học liệu"}
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </IconButton>
            {!isPublished && (
              <IconButton
                variant="standard"
                size="xs"
                onClick={() => onDelete(item.id, item.title)}
                className="text-destructive hover:bg-destructive/10"
                title={"Xóa học liệu"}
                aria-label={"Xóa học liệu"}
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </IconButton>
            )}
          </>
        )}
      </div>
    </div>
  );
}
