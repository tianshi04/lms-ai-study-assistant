"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { ChevronUp, MessageSquare, Pin, ExternalLink, Megaphone } from "lucide-react";
import type { ForumThread, ForumReply } from "@/gen/forum/v1/forum_pb";
import { cn } from "@/lib/utils";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { ForumSolvedBadge } from "@/components/forum/ForumSolvedBadge";
import {
  formatForumDateTime,
  formatForumRoleName,
  isThreadSolved,
} from "@/components/forum/forumHelpers";
import { ForumReplyItem } from "./ForumReplyItem";
import { getRpcClient } from "@/lib/connect_client";
import { ForumService } from "@/gen/forum/v1/forum_pb";

interface ThreadDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  thread: ForumThread | null;
  currentUserId: string;
  isStaffOrAdmin: boolean;
  onVote: (postId: string, isUpvote: boolean) => void;
  onPostReply: (threadId: string, content: string) => Promise<void>;
  onEditReply?: (replyId: string, content: string) => Promise<void>;
  onDeleteThread?: (threadId: string) => void;
  onDeleteReply?: (replyId: string) => void;
  onPinStaffAnswer?: (replyId: string) => void;
  onTogglePinThread?: (threadId: string, isPinned: boolean) => void;
  isNotificationTarget?: boolean;
}

export function ThreadDetailModal({
  isOpen,
  onClose,
  thread,
  currentUserId,
  isStaffOrAdmin,
  onVote,
  onPostReply,
  onEditReply,
  onDeleteThread,
  onDeleteReply,
  onPinStaffAnswer,
  onTogglePinThread,
  isNotificationTarget = false,
}: ThreadDetailModalProps) {
  const [replyContent, setReplyContent] = useState("");
  const [submittingReply, setSubmittingReply] = useState(false);

  // Reply editing state inside modal
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editReplyContent, setEditReplyContent] = useState("");
  const [submittingEditReply, setSubmittingEditReply] = useState(false);

  const handleSaveEditReply = async (replyId: string) => {
    if (!editReplyContent.trim() || submittingEditReply) return;
    setSubmittingEditReply(true);
    try {
      if (onEditReply) {
        await onEditReply(replyId, editReplyContent.trim());
      } else {
        const client = getRpcClient(ForumService);
        await client.updateReply({
          replyId,
          content: editReplyContent.trim(),
        });
      }
      setEditingReplyId(null);
    } catch (err) {
      console.error("Failed to edit reply:", err);
    } finally {
      setSubmittingEditReply(false);
    }
  };

  const sortedReplies = useMemo(() => {
    if (!thread) return [];
    return [...thread.replies].sort((a, b) => {
      // Pinned replies (isStaffAnswer) always appear first at the top
      if (Boolean(a.isStaffAnswer) !== Boolean(b.isStaffAnswer)) {
        return a.isStaffAnswer ? -1 : 1;
      }
      return 0;
    });
  }, [thread]);

  if (!thread) return null;

  const isThreadAuthor = Boolean(currentUserId && thread.authorUserId === currentUserId);
  const canDeleteThread = Boolean(onDeleteThread && (isThreadAuthor || isStaffOrAdmin));
  const formattedCreatedAt = formatForumDateTime(thread.createdAt);

  const handleSendReply = async () => {
    if (!replyContent.trim() || submittingReply) return;
    setSubmittingReply(true);
    try {
      await onPostReply(thread.id, replyContent.trim());
      setReplyContent("");
    } catch (err) {
      console.error("Failed to post reply in modal:", err);
    } finally {
      setSubmittingReply(false);
    }
  };

  const startEditReply = (reply: ForumReply) => {
    setEditingReplyId(reply.id);
    setEditReplyContent(reply.content);
  };

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Content size="xl" className="p-6 max-h-[90vh] flex flex-col">
        <Dialog.Header>
          <Dialog.Icon
            icon={<MessageSquare className="size-6 text-primary" aria-hidden="true" />}
          />
          <Dialog.Title>Chi tiết bài thảo luận</Dialog.Title>
          <Dialog.Description>Xem nội dung câu hỏi và toàn bộ phản hồi</Dialog.Description>
        </Dialog.Header>

        <div className="flex-1 overflow-y-auto pr-1 space-y-5 max-h-[60vh] pt-2">
          {/* Header Badges & Deep Link Navigation */}
          <div className="space-y-3 pb-4 border-b border-border/70">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {isNotificationTarget && (
                  <Badge variant="primary" size="sm">
                    <Pin className="size-3 shrink-0" aria-hidden="true" />
                    <span>Từ thông báo</span>
                  </Badge>
                )}
                {Boolean(
                  thread.title.trim().toLowerCase().startsWith("[thông báo]") ||
                  thread.title.trim().toLowerCase().startsWith("[thong bao]") ||
                  thread.title.trim().toLowerCase().startsWith("[announcement]"),
                ) && (
                  <Badge variant="primary" size="sm">
                    <Megaphone className="size-3 shrink-0" aria-hidden="true" />
                    <span>Thông báo giảng viên</span>
                  </Badge>
                )}
                {thread.isStaffPinned && (
                  <Badge variant="warning" size="sm">
                    Đã ghim
                  </Badge>
                )}
                {isThreadSolved(thread) && <ForumSolvedBadge />}
              </div>

              {/* 2-Way Deep Link Button to Classroom */}
              {thread.courseId && (
                <Button
                  variant="tonal"
                  size="xs"
                  render={
                    <Link
                      href={`/learn/${thread.courseId}?tab=forum&threadId=${thread.id}`}
                      onClick={onClose}
                    />
                  }
                >
                  <span>Mở trong phòng học</span>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
              <div className="flex items-center gap-3">
                <Avatar name={thread.authorName || "Thành viên LMS"} size="md" />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="font-semibold text-foreground text-sm">
                      {thread.authorName || "Thành viên LMS"}
                    </h4>
                    <Badge variant="outlined" size="sm">
                      {formatForumRoleName(thread.authorRole)}
                    </Badge>
                  </div>
                  {formattedCreatedAt && (
                    <time
                      dateTime={thread.createdAt}
                      className="block text-xs text-muted-foreground tabular-nums mt-0.5"
                    >
                      {formattedCreatedAt}
                    </time>
                  )}
                </div>
              </div>

              {/* Main Thread Actions Toolbar */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {onTogglePinThread && isStaffOrAdmin && (
                  <Button
                    type="button"
                    variant={thread.isStaffPinned ? "tonal" : "outlined"}
                    size="xs"
                    onClick={() => onTogglePinThread(thread.id, !thread.isStaffPinned)}
                    title={
                      thread.isStaffPinned
                        ? "Bỏ ghim bài viết này"
                        : "Ghim bài viết lên đầu diễn đàn"
                    }
                  >
                    <Pin
                      aria-hidden="true"
                      className={cn("size-3.5", thread.isStaffPinned && "fill-current")}
                    />
                    <span>{thread.isStaffPinned ? "Bỏ ghim bài" : "Ghim bài viết"}</span>
                  </Button>
                )}

                {canDeleteThread && onDeleteThread && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onDeleteThread(thread.id)}
                  >
                    Xóa
                  </Button>
                )}

                <Button
                  type="button"
                  variant={thread.isUpvotedByMe ? "tonal" : "outlined"}
                  size="xs"
                  onClick={() => onVote(thread.id, !thread.isUpvotedByMe)}
                  title={thread.isUpvotedByMe ? "Bỏ đánh dấu hữu ích" : "Đánh dấu hữu ích"}
                  aria-label={thread.isUpvotedByMe ? "Bỏ đánh dấu hữu ích" : "Đánh dấu hữu ích"}
                  aria-pressed={thread.isUpvotedByMe}
                >
                  <ChevronUp aria-hidden="true" className="size-3.5" />
                  <span className="font-semibold tabular-nums">{thread.upvoteCount} Hữu ích</span>
                </Button>
              </div>
            </div>
          </div>

          {/* Thread Main Content */}
          <div className="space-y-3">
            <h2 className="text-lg font-bold text-foreground tracking-tight leading-snug">
              {thread.title}
            </h2>
            {thread.content && (
              <div className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed p-4 bg-muted/40 rounded-xl border border-border/70">
                {thread.content}
              </div>
            )}
          </div>

          {/* Action bar info */}
          <div className="flex items-center justify-between text-xs text-muted-foreground pt-2 border-t border-border/60">
            <div className="flex items-center gap-1.5 font-medium">
              <MessageSquare aria-hidden="true" className="size-4 text-primary" />
              <span className="tabular-nums">{thread.replies.length} phản hồi</span>
            </div>
            {isThreadAuthor && <span className="text-xs text-primary font-medium">Tác giả</span>}
          </div>

          {/* Thread Replies List */}
          <div className="space-y-3 pt-1">
            <h3 className="text-xs font-semibold text-foreground tabular-nums">
              Tất cả phản hồi ({thread.replies.length})
            </h3>

            {sortedReplies.length === 0 ? (
              <div className="text-center py-8 text-xs text-muted-foreground bg-muted/30 rounded-xl border border-dashed border-border">
                Chưa có phản hồi nào. Hãy là người đầu tiên trao đổi ý kiến.
              </div>
            ) : (
              <div className="space-y-3">
                {sortedReplies.map((reply) => (
                  <ForumReplyItem
                    key={reply.id}
                    reply={reply}
                    currentUserId={currentUserId}
                    isStaffOrAdmin={isStaffOrAdmin}
                    isEditing={editingReplyId === reply.id}
                    editReplyContent={editReplyContent}
                    submittingEditReply={submittingEditReply}
                    onStartEdit={startEditReply}
                    onCancelEdit={() => setEditingReplyId(null)}
                    onSaveEdit={() => handleSaveEditReply(reply.id)}
                    onDelete={onDeleteReply ? onDeleteReply : () => {}}
                    onVote={onVote}
                    onContentChange={setEditReplyContent}
                    onPinStaffAnswer={onPinStaffAnswer}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Comment Box */}
        <div className="pt-4 border-t border-border/70 mt-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-start gap-3">
            <div className="flex-1">
              <Textarea
                value={replyContent}
                onChange={(e) => setReplyContent(e.target.value)}
                placeholder="Viết câu trả lời hoặc thảo luận của bạn…"
                aria-label="Nội dung phản hồi"
                rows={2}
                className="max-h-36"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    handleSendReply();
                  }
                }}
              />
              <p className="text-xs text-muted-foreground mt-1.5 px-0.5">
                Nhấn{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-muted text-xs font-mono border border-border">
                  Ctrl + Enter
                </kbd>{" "}
                để gửi nhanh
              </p>
            </div>
            <Button
              type="button"
              variant="filled"
              size="sm"
              onClick={handleSendReply}
              disabled={!replyContent.trim() || submittingReply}
              className="shrink-0"
            >
              {submittingReply ? "Đang gửi…" : "Gửi"}
            </Button>
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Root>
  );
}
