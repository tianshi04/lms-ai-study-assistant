"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Pin, ChevronUp, MessageSquare, MessageSquarePlus, Trash2 } from "lucide-react";
import { getRpcClient } from "@/lib/connect_client";
import {
  ForumService,
  ThreadResolutionFilter,
  type ForumThread,
  type ForumReply,
} from "@/gen/forum/v1/forum_pb";
import { ForumReplyItem } from "@/components/forum/ForumReplyItem";
import { ForumSearchAndFilterBar } from "@/components/forum/ForumSearchAndFilterBar";
import { ForumSolvedBadge } from "@/components/forum/ForumSolvedBadge";
import {
  applyOptimisticVoteToThread,
  applyReplyToThreadSnapshot,
  applyVoteCountToThread,
  formatForumRoleName,
  isThreadSolved,
  pinReplyInThreadSnapshot,
  removeReplyFromThreadSnapshot,
} from "@/components/forum/forumHelpers";
import { ThreadDetailModal } from "@/components/forum/ThreadDetailModal";
import { useAuth } from "@/components/providers/AuthProvider";
import { useCourseDetailQuery } from "@/lib/queries/useCatalogQueries";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { usePageAction } from "@/lib/ai_page_actions";

interface ForumTabProps {
  courseId: string;
  itemId: string;
  targetThreadId?: string;
}

export function ForumTab({ courseId, itemId, targetThreadId }: ForumTabProps) {
  const [threads, setThreads] = useState<ForumThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [resolutionFilter, setResolutionFilter] = useState<ThreadResolutionFilter>(
    ThreadResolutionFilter.UNSPECIFIED,
  );
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const hasLoadedOnceRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const { userId: authUserId, isSuperAdmin } = useAuth();
  const currentUserId = authUserId || "";
  const { data: courseRes } = useCourseDetailQuery(courseId);
  const course = courseRes?.course;

  const isCourseStaffOrAdmin = Boolean(
    isSuperAdmin ||
    (course &&
      (course.ownerId === currentUserId ||
        course.coInstructorIds?.includes(currentUserId) ||
        course.taIds?.includes(currentUserId))),
  );

  // Register Studio Q&A page actions only on course-level Q&A (not inside /learn player)
  const isCourseLevelQna = !itemId;

  usePageAction({
    id: "search-course-qna",
    label: "Tìm kiếm câu hỏi thảo luận trong khóa học theo từ khóa",
    policy: "auto",
    enabled: isCourseLevelQna,
    paramsHint: "Từ khóa câu hỏi hoặc chủ đề",
    run: (value) => {
      const next = (value ?? "").trim();
      setSearchQuery(next);
      setDebouncedSearchQuery(next);
      return next
        ? `Đã tìm thảo luận với từ khóa "${next}".`
        : "Đã xóa từ khóa tìm kiếm thảo luận.";
    },
  });

  usePageAction({
    id: "filter-course-qna-resolution",
    label: "Lọc câu hỏi thảo luận theo trạng thái giải đáp (ALL / SOLVED / UNSOLVED)",
    policy: "auto",
    enabled: isCourseLevelQna,
    paramsHint: "ALL | SOLVED | UNSOLVED",
    run: (value) => {
      const normalized = (value || "").trim().toUpperCase();
      if (!normalized || normalized === "ALL") {
        setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
        return "Đã hiển thị tất cả câu hỏi thảo luận.";
      }
      if (normalized === "SOLVED") {
        setResolutionFilter(ThreadResolutionFilter.SOLVED);
        return "Đã lọc các câu hỏi đã được giải đáp.";
      }
      if (normalized === "UNSOLVED") {
        setResolutionFilter(ThreadResolutionFilter.UNSOLVED);
        return "Đã lọc các câu hỏi chưa được giải đáp.";
      }
      throw new Error("Trạng thái lọc không hợp lệ (ALL, SOLVED hoặc UNSOLVED).");
    },
  });

  usePageAction({
    id: "reset-course-qna-filters",
    label: "Xóa bộ lọc tìm kiếm và trạng thái thảo luận khóa học",
    policy: "auto",
    enabled: isCourseLevelQna,
    run: () => {
      setSearchQuery("");
      setDebouncedSearchQuery("");
      setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
      return "Đã đặt lại bộ lọc thảo luận khóa học.";
    },
  });

  // Thread Edit State
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editThreadTitle, setEditThreadTitle] = useState("");
  const [editThreadContent, setEditThreadContent] = useState("");
  const [submittingEditThread, setSubmittingEditThread] = useState(false);

  // Reply inputs: threadId -> content
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});

  // In-flight voting requests state
  const [votingPostIds, setVotingPostIds] = useState<Set<string>>(new Set());

  // Reply Edit State
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editReplyContent, setEditReplyContent] = useState("");
  const [submittingEditReply, setSubmittingEditReply] = useState(false);

  // Delete Confirm Modal State
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);
  const [isDeletingThread, setIsDeletingThread] = useState(false);
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null);
  const [isDeletingReply, setIsDeletingReply] = useState(false);

  // Selected Modal Thread for Facebook Post Style View
  const [selectedModalThreadId, setSelectedModalThreadId] = useState<string | null>(null);
  const [modalThreadSnapshot, setModalThreadSnapshot] = useState<ForumThread | null>(null);
  const selectedModalThreadIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedModalThreadIdRef.current = selectedModalThreadId;
  }, [selectedModalThreadId]);

  const autoOpenedRef = useRef(false);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    const timer = setTimeout(
      () => {
        setDebouncedSearchQuery(trimmed);
      },
      trimmed ? 300 : 0,
    );
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const fetchThreadsRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    let cancelled = false;

    const doFetch = async () => {
      const seq = ++fetchSeqRef.current;
      // Defer past synchronous effect body so refreshing state satisfies react lint rules cleanly.
      await Promise.resolve();
      if (cancelled || seq !== fetchSeqRef.current) return;
      if (hasLoadedOnceRef.current) {
        setIsRefreshing(true);
      }
      try {
        const client = getRpcClient(ForumService);
        const res = await client.listThreads({
          courseId,
          itemId,
          searchQuery: debouncedSearchQuery,
          resolutionFilter,
        });
        if (!cancelled && seq === fetchSeqRef.current) {
          hasLoadedOnceRef.current = true;
          setThreads(res.threads);
          const activeModalId = selectedModalThreadIdRef.current;
          if (activeModalId) {
            const matched = res.threads.find((t) => t.id === activeModalId);
            if (matched) {
              setModalThreadSnapshot(matched);
            }
          }
        }
      } catch (err) {
        if (!cancelled && seq === fetchSeqRef.current) {
          console.error("Error fetching forum threads:", err);
        }
      } finally {
        if (!cancelled && seq === fetchSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    };

    fetchThreadsRef.current = doFetch;
    void doFetch();

    return () => {
      cancelled = true;
    };
  }, [courseId, itemId, debouncedSearchQuery, resolutionFilter]);

  const fetchThreads = useCallback(() => fetchThreadsRef.current(), []);

  // Auto-scroll or auto-open target thread from notification URL
  useEffect(() => {
    if (targetThreadId && threads.length > 0 && !autoOpenedRef.current) {
      const targetThread = threads.find((t) => t.id === targetThreadId);
      if (!targetThread) return;
      autoOpenedRef.current = true;
      const timer = setTimeout(() => {
        setModalThreadSnapshot(targetThread);
        setSelectedModalThreadId(targetThreadId);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [targetThreadId, threads]);

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || submitting) return;

    setSubmitting(true);
    try {
      const client = getRpcClient(ForumService);
      await client.createThread({
        courseId,
        itemId,
        title: newTitle.trim(),
        content: newContent.trim(),
      });
      setNewTitle("");
      setNewContent("");
      const willRefetchFromEffect =
        Boolean(debouncedSearchQuery) || resolutionFilter !== ThreadResolutionFilter.UNSPECIFIED;
      setSearchQuery("");
      if (willRefetchFromEffect) {
        setDebouncedSearchQuery("");
        setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
      } else {
        await fetchThreads();
      }
    } catch (err) {
      console.error("Error creating thread:", err);
    } finally {
      setSubmitting(false);
    }
  };

  const startEditThread = (thread: ForumThread) => {
    setEditingThreadId(thread.id);
    setEditThreadTitle(thread.title);
    setEditThreadContent(thread.content);
  };

  const handleUpdateThread = async (threadId: string) => {
    if (!editThreadTitle.trim()) return;
    setSubmittingEditThread(true);
    try {
      const client = getRpcClient(ForumService);
      await client.updateThread({
        threadId,
        title: editThreadTitle,
        content: editThreadContent,
      });
      setEditingThreadId(null);
      fetchThreads();
    } catch (err) {
      console.error("Error updating thread:", err);
    } finally {
      setSubmittingEditThread(false);
    }
  };

  const handleDeleteThread = (threadId: string) => {
    setDeletingThreadId(threadId);
  };

  const executeDeleteThread = async () => {
    if (!deletingThreadId) return;
    setIsDeletingThread(true);
    try {
      const client = getRpcClient(ForumService);
      await client.deleteThread({ threadId: deletingThreadId });
      if (selectedModalThreadId === deletingThreadId) {
        setSelectedModalThreadId(null);
        setModalThreadSnapshot(null);
      }
      fetchThreads();
    } catch (err) {
      console.error("Error deleting thread:", err);
    } finally {
      setIsDeletingThread(false);
      setDeletingThreadId(null);
    }
  };

  const handlePostReply = async (threadId: string) => {
    const content = replyInputs[threadId] || "";
    if (!content.trim()) return;

    try {
      const client = getRpcClient(ForumService);
      await client.postReply({
        threadId,
        content,
      });
      setReplyInputs((prev) => ({ ...prev, [threadId]: "" }));
      fetchThreads();
    } catch (err) {
      console.error("Error posting reply:", err);
    }
  };

  const startEditReply = (reply: ForumReply) => {
    setEditingReplyId(reply.id);
    setEditReplyContent(reply.content);
  };

  const handleUpdateReply = async (replyId: string) => {
    if (!editReplyContent.trim()) return;
    setSubmittingEditReply(true);
    try {
      const client = getRpcClient(ForumService);
      await client.updateReply({
        replyId,
        content: editReplyContent,
      });
      setEditingReplyId(null);
      fetchThreads();
    } catch (err) {
      console.error("Error updating reply:", err);
    } finally {
      setSubmittingEditReply(false);
    }
  };

  const handleDeleteReply = (replyId: string) => {
    setDeletingReplyId(replyId);
  };

  const executeDeleteReply = async () => {
    if (!deletingReplyId) return;
    setIsDeletingReply(true);
    try {
      const client = getRpcClient(ForumService);
      await client.deleteReply({ replyId: deletingReplyId });
      setModalThreadSnapshot((prev) =>
        prev ? removeReplyFromThreadSnapshot(prev, deletingReplyId) : null,
      );
      fetchThreads();
    } catch (err) {
      console.error("Error deleting reply:", err);
    } finally {
      setIsDeletingReply(false);
      setDeletingReplyId(null);
    }
  };

  const handlePinStaffAnswer = async (replyId: string) => {
    try {
      const client = getRpcClient(ForumService);
      await client.pinStaffAnswer({ replyId });
      setModalThreadSnapshot((prev) => (prev ? pinReplyInThreadSnapshot(prev, replyId) : prev));
      fetchThreads();
    } catch (err) {
      console.error("Failed to pin staff answer:", err);
    }
  };

  const handleTogglePinThread = async (threadId: string, isPinned: boolean) => {
    try {
      const client = getRpcClient(ForumService);
      await client.pinThread({ threadId, isPinned });
      fetchThreads();
    } catch (err) {
      console.error("Failed to pin thread:", err);
    }
  };

  const handleVote = async (postId: string, isUpvote: boolean) => {
    if (votingPostIds.has(postId)) return;
    setVotingPostIds((prev) => new Set(prev).add(postId));

    setThreads((prevThreads) => prevThreads.map((t) => applyOptimisticVoteToThread(t, postId)));
    setModalThreadSnapshot((prev) => (prev ? applyOptimisticVoteToThread(prev, postId) : null));

    try {
      const client = getRpcClient(ForumService);
      const res = await client.votePost({ postId, isUpvote });

      setThreads((prevThreads) =>
        prevThreads.map((t) => applyVoteCountToThread(t, postId, res.updatedUpvoteCount)),
      );
      setModalThreadSnapshot((prev) =>
        prev ? applyVoteCountToThread(prev, postId, res.updatedUpvoteCount) : null,
      );
    } catch (err) {
      console.error("Error voting:", err);
      fetchThreads();
    } finally {
      setVotingPostIds((prev) => {
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
    }
  };

  if (loading) {
    return (
      <div className="p-4 text-xs text-muted-foreground flex items-center justify-center gap-2">
        <Progress.Circular size="sm" ariaLabel="Đang tải bài thảo luận" />
        <span aria-live="polite">Đang tải bài thảo luận…</span>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Create New Quick Question Form */}
      <form
        onSubmit={handleCreateThread}
        className="w-full bg-surface-container-low/50 border border-outline-variant/60 rounded-2xl p-4 space-y-3"
      >
        <h4 className="text-xs font-bold text-on-surface uppercase tracking-wider flex items-center gap-2">
          <MessageSquarePlus className="size-3.5 text-primary" aria-hidden="true" />
          <span>{"Thảo luận bài học"}</span>
        </h4>
        <Input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="Đặt câu hỏi thảo luận cho bài học này…"
          className="bg-surface-container-lowest"
        />
        {newTitle.trim() && (
          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
            <Textarea
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Chi tiết câu hỏi (nếu có)…"
              rows={2}
              className="bg-surface-container-lowest flex-1 min-h-15"
            />
            <Button
              type="submit"
              disabled={submitting || !newTitle.trim()}
              size="sm"
              className="font-bold shadow-xs"
            >
              Đăng Thảo Luận
            </Button>
          </div>
        )}
      </form>

      {/* Search & Solved Filter Bar */}
      <ForumSearchAndFilterBar
        compact
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        resolutionFilter={resolutionFilter}
        onResolutionChange={setResolutionFilter}
        isSearching={isRefreshing}
      />

      {/* Threads List */}
      {threads.length === 0 ? (
        <div className="w-full border border-dashed border-outline-variant/70 bg-surface-container-low/30 p-6 rounded-2xl text-center text-xs text-on-surface-variant flex flex-col items-center justify-center gap-2">
          <MessageSquare className="size-6 text-on-surface-variant/50" aria-hidden="true" />
          {Boolean(debouncedSearchQuery) ||
          resolutionFilter !== ThreadResolutionFilter.UNSPECIFIED ? (
            <>
              <span>{"Không tìm thấy thảo luận phù hợp."}</span>
              <Button
                type="button"
                variant="outlined"
                size="sm"
                onClick={() => {
                  setSearchQuery("");
                  setDebouncedSearchQuery("");
                  setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
                }}
              >
                Xóa bộ lọc
              </Button>
            </>
          ) : (
            <span>
              {"Chưa có câu hỏi thảo luận nào cho bài học này. Hãy gửi thắc mắc đầu tiên của bạn!"}
            </span>
          )}
        </div>
      ) : (
        <div className="w-full space-y-3">
          {threads.map((thread) => {
            const isThreadAuthor = Boolean(currentUserId && thread.authorUserId === currentUserId);
            const canDeleteThread = isThreadAuthor || isCourseStaffOrAdmin;
            const isEditingThisThread = editingThreadId === thread.id;
            const isTarget = targetThreadId === thread.id;
            const threadSolved = isThreadSolved(thread);

            return (
              <div
                key={thread.id}
                id={`thread-${thread.id}`}
                className={`w-full bg-surface-container-lowest border ${
                  isTarget
                    ? "border-primary ring-2 ring-primary/40 bg-primary-container/20"
                    : "border-outline-variant/70 hover:border-primary/40 shadow-2xs"
                } rounded-2xl p-4 text-xs space-y-2.5 transition`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1">
                      {isTarget && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-primary/15 text-primary border border-primary/30">
                          <Pin className="size-3 shrink-0" aria-hidden="true" />
                          <span>Thảo luận từ thông báo</span>
                        </span>
                      )}
                      {thread.isStaffPinned && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-warning/15 text-warning-text border border-warning/30">
                          <Pin aria-hidden="true" className="size-3 text-warning-text" />
                          Staff Pinned
                        </span>
                      )}
                      {threadSolved && <ForumSolvedBadge />}
                      <span className="font-bold text-on-surface">{thread.authorName}</span>
                      <span className="text-xs text-on-surface-variant">
                        ({formatForumRoleName(thread.authorRole)})
                      </span>
                      {thread.isEdited && (
                        <span className="text-xs text-warning-text font-medium italic">
                          {"(Đã chỉnh sửa)"}
                        </span>
                      )}
                      {isThreadAuthor && (
                        <Button
                          type="button"
                          variant="text"
                          size="sm"
                          onClick={() => startEditThread(thread)}
                          className="text-xs font-bold text-on-surface-variant hover:text-primary h-auto p-0.5"
                        >
                          {"Sửa"}
                        </Button>
                      )}
                      {canDeleteThread && (
                        <Button
                          type="button"
                          variant="text"
                          size="sm"
                          onClick={() => handleDeleteThread(thread.id)}
                          className="text-xs font-bold text-on-surface-variant hover:text-destructive h-auto p-0.5"
                        >
                          {"Xóa"}
                        </Button>
                      )}
                    </div>

                    {isEditingThisThread ? (
                      <div className="space-y-2 my-1">
                        <Input
                          value={editThreadTitle}
                          onChange={(e) => setEditThreadTitle(e.target.value)}
                          aria-label="Tiêu đề câu hỏi"
                          className="font-bold text-xs"
                        />
                        <Textarea
                          value={editThreadContent}
                          onChange={(e) => setEditThreadContent(e.target.value)}
                          placeholder="Chi tiết câu hỏi (nếu có)…"
                          aria-label="Chi tiết câu hỏi"
                          rows={2}
                        />
                        <div className="flex justify-end gap-1.5">
                          <Button
                            variant="outlined"
                            size="sm"
                            type="button"
                            onClick={() => setEditingThreadId(null)}
                          >
                            {"Hủy"}
                          </Button>
                          <Button
                            size="sm"
                            type="button"
                            onClick={() => handleUpdateThread(thread.id)}
                            disabled={submittingEditThread || !editThreadTitle.trim()}
                          >
                            {"Lưu thay đổi"}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="text"
                        onClick={() => {
                          setModalThreadSnapshot(thread);
                          setSelectedModalThreadId(thread.id);
                        }}
                        className="text-left w-full justify-start h-auto p-0 group/title hover:bg-transparent shadow-none"
                        title="Bấm để mở rộng bài viết"
                      >
                        <h4 className="font-bold text-on-surface text-sm group-hover/title:text-primary transition-colors text-left">
                          {thread.title}
                        </h4>
                      </Button>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outlined"
                    onClick={() => handleVote(thread.id, true)}
                    className={`rounded-full text-xs font-bold ${
                      thread.isUpvotedByMe
                        ? "bg-primary-container border-primary/30 text-on-primary-container"
                        : "bg-surface-container-lowest border-outline-variant text-on-surface hover:bg-surface-container-high"
                    }`}
                    title={thread.isUpvotedByMe ? "Đã Upvote (Bấm để Hủy)" : "Upvote"}
                    aria-label={thread.isUpvotedByMe ? "Hủy Upvote" : "Upvote"}
                  >
                    <ChevronUp
                      aria-hidden="true"
                      className={`w-4 h-4 ${thread.isUpvotedByMe ? "text-primary font-extrabold" : ""}`}
                    />
                    <span>{thread.upvoteCount}</span>
                  </Button>
                </div>

                {/* Replies */}
                {thread.replies.length > 0 && (
                  <div className="pl-3 border-l-2 border-outline-variant space-y-2 pt-1">
                    {[...thread.replies]
                      .sort((a, b) => {
                        if (Boolean(a.isStaffAnswer) !== Boolean(b.isStaffAnswer)) {
                          return a.isStaffAnswer ? -1 : 1;
                        }
                        return 0;
                      })
                      .map((reply) => (
                        <ForumReplyItem
                          key={reply.id}
                          reply={reply}
                          currentUserId={currentUserId}
                          isStaffOrAdmin={isCourseStaffOrAdmin}
                          isEditing={editingReplyId === reply.id}
                          editReplyContent={editReplyContent}
                          submittingEditReply={submittingEditReply}
                          onStartEdit={startEditReply}
                          onCancelEdit={() => setEditingReplyId(null)}
                          onSaveEdit={handleUpdateReply}
                          onDelete={handleDeleteReply}
                          onVote={handleVote}
                          onContentChange={setEditReplyContent}
                        />
                      ))}
                  </div>
                )}

                {/* Inline Reply Input */}
                <div className="flex gap-2 items-center pt-1">
                  <Input
                    value={replyInputs[thread.id] || ""}
                    onChange={(e) =>
                      setReplyInputs((prev) => ({ ...prev, [thread.id]: e.target.value }))
                    }
                    placeholder="Trả lời…"
                    aria-label="Nhập nội dung trả lời"
                    spellCheck={false}
                    className="flex-1 rounded-full text-xs"
                  />
                  <Button
                    type="button"
                    onClick={() => handlePostReply(thread.id)}
                    disabled={!(replyInputs[thread.id] || "").trim()}
                    className="rounded-full text-xs font-bold px-3.5"
                  >
                    Gửi
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Thread Detail Modal (Facebook Post Style) */}
      <ThreadDetailModal
        isOpen={Boolean(selectedModalThreadId)}
        onClose={() => {
          setSelectedModalThreadId(null);
          setModalThreadSnapshot(null);
        }}
        thread={threads.find((t) => t.id === selectedModalThreadId) ?? modalThreadSnapshot}
        currentUserId={currentUserId}
        isStaffOrAdmin={isCourseStaffOrAdmin}
        onVote={handleVote}
        onPostReply={async (threadId, content) => {
          const client = getRpcClient(ForumService);
          const res = await client.postReply({ threadId, content });
          if (res.reply) {
            const postedReply = res.reply;
            setModalThreadSnapshot((prev) =>
              prev && prev.id === threadId ? applyReplyToThreadSnapshot(prev, postedReply) : prev,
            );
          }
          fetchThreads();
        }}
        onEditReply={async (replyId, content) => {
          const client = getRpcClient(ForumService);
          await client.updateReply({ replyId, content });
          fetchThreads();
        }}
        onDeleteThread={handleDeleteThread}
        onDeleteReply={handleDeleteReply}
        onPinStaffAnswer={handlePinStaffAnswer}
        onTogglePinThread={handleTogglePinThread}
        isNotificationTarget={targetThreadId === selectedModalThreadId}
      />

      <Dialog.Root
        open={Boolean(deletingThreadId)}
        onOpenChange={(open) => {
          if (!open) setDeletingThreadId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon
              className="bg-destructive/10 text-destructive"
              icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />}
            />
            <Dialog.Title>Xác nhận xóa bài viết</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn xóa bài viết này không? Thao tác này không thể hoàn tác.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setDeletingThreadId(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-error text-on-error hover:bg-destructive-hover active:bg-destructive-active"
              onClick={executeDeleteThread}
              disabled={isDeletingThread}
            >
              Xóa bài viết
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(deletingReplyId)}
        onOpenChange={(open) => {
          if (!open) setDeletingReplyId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon
              className="bg-destructive/10 text-destructive"
              icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />}
            />
            <Dialog.Title>Xác nhận xóa phản hồi</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn xóa phản hồi này không? Thao tác này không thể hoàn tác.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setDeletingReplyId(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-error text-on-error hover:bg-destructive-hover active:bg-destructive-active"
              onClick={executeDeleteReply}
              disabled={isDeletingReply}
            >
              Xóa phản hồi
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
