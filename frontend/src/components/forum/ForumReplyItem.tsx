"use client";

import { CheckCircle2, ChevronUp, Pin } from "lucide-react";
import type { ForumReply } from "@/gen/forum/v1/forum_pb";
import { cn } from "@/lib/utils";
import { formatForumDateTime } from "@/components/forum/forumHelpers";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";

export interface ForumReplyItemProps {
  reply: ForumReply;
  currentUserId: string;
  isStaffOrAdmin: boolean;
  isEditing: boolean;
  editReplyContent: string;
  submittingEditReply: boolean;
  onStartEdit: (reply: ForumReply) => void;
  onCancelEdit: () => void;
  onSaveEdit: (replyId: string) => void;
  onDelete: (replyId: string) => void;
  onVote: (replyId: string, isUpvote: boolean) => void;
  onContentChange: (content: string) => void;
  onPinStaffAnswer?: (replyId: string) => void;
}

function formatRole(role: string): { label: string; variant: "warning" | "primary" | "secondary" } {
  if (!role) return { label: "Học viên", variant: "secondary" };
  const r = role.toUpperCase();
  if (r.includes("ADMIN") || r.includes("SUPER_ADMIN") || r === "3") {
    return { label: "Quản trị viên", variant: "primary" };
  }
  if (r.includes("INSTRUCTOR") || r === "2") return { label: "Giảng viên", variant: "warning" };
  if (r.includes("TA") || r.includes("TEACHING ASSISTANT")) {
    return { label: "Trợ giảng (TA)", variant: "warning" };
  }
  return { label: "Học viên", variant: "secondary" };
}

export function ForumReplyItem({
  reply,
  currentUserId,
  isStaffOrAdmin,
  isEditing,
  editReplyContent,
  submittingEditReply,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onVote,
  onContentChange,
  onPinStaffAnswer,
}: ForumReplyItemProps) {
  const isReplyAuthor = Boolean(currentUserId && reply.authorUserId === currentUserId);
  const canDeleteReply = isReplyAuthor || isStaffOrAdmin;
  const roleInfo = formatRole(reply.authorRole);
  const formattedDate = formatForumDateTime(reply.createdAt);

  return (
    <div
      className={cn(
        "p-3.5 sm:p-4 rounded-xl border transition-colors",
        reply.isStaffAnswer
          ? "bg-surface-container border-border border-s-2 border-s-warning"
          : "bg-card border-border/80",
      )}
    >
      {/* Top Header: Author Info on Left, Actions Toolbar on Right */}
      <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={reply.authorName || "Thành viên"} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-xs sm:text-sm text-foreground truncate">
                {reply.authorName || "Thành viên LMS"}
              </span>
              <Badge variant={roleInfo.variant} size="sm">
                {roleInfo.label}
              </Badge>
              {reply.isStaffAnswer && (
                <Badge variant="warning" size="sm">
                  <CheckCircle2 aria-hidden="true" className="size-3 text-warning-text" />
                  <span>Phản hồi chính thức</span>
                </Badge>
              )}
              {reply.isEdited && (
                <span className="text-xs text-warning-text font-medium italic">(Đã chỉnh sửa)</span>
              )}
            </div>
            {formattedDate && (
              <time
                dateTime={reply.createdAt}
                className="block text-xs text-muted-foreground tabular-nums mt-0.5"
              >
                {formattedDate}
              </time>
            )}
          </div>
        </div>

        {/* Action Controls Toolbar */}
        <div className="flex items-center gap-1 shrink-0">
          {onPinStaffAnswer && isStaffOrAdmin && (
            <Button
              type="button"
              variant={reply.isStaffAnswer ? "tonal" : "outlined"}
              size="xs"
              onClick={() => onPinStaffAnswer(reply.id)}
              title={
                reply.isStaffAnswer
                  ? "Bỏ ghim câu trả lời"
                  : "Ghim làm câu trả lời chính thức của giảng viên"
              }
            >
              <Pin
                aria-hidden="true"
                className={cn("size-3.5", reply.isStaffAnswer && "fill-current")}
              />
              <span>{reply.isStaffAnswer ? "Bỏ ghim" : "Ghim"}</span>
            </Button>
          )}

          {isReplyAuthor && (
            <Button type="button" variant="ghost" size="xs" onClick={() => onStartEdit(reply)}>
              Sửa
            </Button>
          )}

          {canDeleteReply && (
            <Button type="button" variant="ghost" size="xs" onClick={() => onDelete(reply.id)}>
              Xóa
            </Button>
          )}

          <Button
            type="button"
            variant={reply.isUpvotedByMe ? "tonal" : "outlined"}
            size="xs"
            onClick={() => onVote(reply.id, !reply.isUpvotedByMe)}
            title={reply.isUpvotedByMe ? "Bỏ đánh dấu hữu ích" : "Đánh dấu hữu ích"}
            aria-label={reply.isUpvotedByMe ? "Bỏ đánh dấu hữu ích" : "Đánh dấu hữu ích"}
            aria-pressed={reply.isUpvotedByMe}
          >
            <ChevronUp aria-hidden="true" className="size-3.5" />
            <span className="font-semibold tabular-nums">{reply.upvoteCount}</span>
          </Button>
        </div>
      </div>

      {/* Reply Body Content / Editing Form */}
      {isEditing ? (
        <div className="space-y-2 mt-3 pt-2 border-t border-border/60">
          <Textarea
            value={editReplyContent}
            onChange={(e) => onContentChange(e.target.value)}
            rows={3}
            placeholder="Nhập nội dung chỉnh sửa…"
            aria-label="Nội dung phản hồi"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outlined" size="xs" onClick={onCancelEdit}>
              Hủy
            </Button>
            <Button
              type="button"
              variant="filled"
              size="xs"
              onClick={() => onSaveEdit(reply.id)}
              disabled={submittingEditReply || !editReplyContent.trim()}
            >
              Lưu thay đổi
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed mt-2.5 break-words">
          {reply.content}
        </p>
      )}
    </div>
  );
}
