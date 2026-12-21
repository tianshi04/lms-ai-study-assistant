"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import {
  ArrowRight,
  Check,
  ChevronUp,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { getRpcClient } from "@/lib/connect_client";
import { ForumService, ThreadResolutionFilter, type ForumThread } from "@/gen/forum/v1/forum_pb";
import {
  applyOptimisticVoteToThread,
  applyReplyToThreadSnapshot,
  applyVoteCountToThread,
  formatForumDateTime,
  formatForumRoleName,
  isThreadSolved,
  pinReplyInThreadSnapshot,
  removeReplyFromThreadSnapshot,
} from "@/components/forum/forumHelpers";
import { ThreadDetailModal } from "@/components/forum/ThreadDetailModal";
import { useAuth } from "@/components/providers/AuthProvider";
import { useCourseDetailQuery } from "@/lib/queries/useCatalogQueries";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/Badge";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { usePageAction } from "@/lib/ai_page_actions";

interface ForumTabProps {
  courseId: string;
  itemId: string;
  targetThreadId?: string;
}

const FILTER_OPTIONS: Array<{ value: ThreadResolutionFilter; label: string }> = [
  { value: ThreadResolutionFilter.UNSPECIFIED, label: "Tất cả" },
  { value: ThreadResolutionFilter.SOLVED, label: "Đã giải đáp" },
  { value: ThreadResolutionFilter.UNSOLVED, label: "Chưa giải đáp" },
];

function formatCompactForumDate(isoString?: string): string {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return formatForumDateTime(isoString);
  const now = new Date();
  const isSameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isSameDay) {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  if (date.getFullYear() === now.getFullYear()) {
    return `${dd}/${mm}`;
  }
  return `${dd}/${mm}/${date.getFullYear()}`;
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

  // Create Question Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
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

  // In-flight voting requests state
  const [votingPostIds, setVotingPostIds] = useState<Set<string>>(new Set());

  // Delete Confirm Modal State
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);
  const [isDeletingThread, setIsDeletingThread] = useState(false);
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null);
  const [isDeletingReply, setIsDeletingReply] = useState(false);

  // Selected Modal Thread for Master-Detail View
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

  // Auto-open target thread from notification URL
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
      setIsCreateModalOpen(false);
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

  const handleUpdateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingThreadId || !editThreadTitle.trim()) return;
    setSubmittingEditThread(true);
    try {
      const client = getRpcClient(ForumService);
      await client.updateThread({
        threadId: editingThreadId,
        title: editThreadTitle.trim(),
        content: editThreadContent.trim(),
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

  const openThreadDetail = (thread: ForumThread) => {
    setModalThreadSnapshot(thread);
    setSelectedModalThreadId(thread.id);
  };

  const hasActiveFilters =
    Boolean(debouncedSearchQuery) || resolutionFilter !== ThreadResolutionFilter.UNSPECIFIED;

  if (loading) {
    return (
      <div className="p-4 text-xs text-muted-foreground flex items-center justify-center gap-2">
        <Progress.Circular size="sm" ariaLabel="Đang tải thảo luận" />
        <span aria-live="polite">Đang tải thảo luận…</span>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3.5">
      {/* Row 1: Compact Search + Ask Button */}
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0">
          <Input
            type="text"
            name="forumSearch"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm câu hỏi…"
            aria-label="Tìm kiếm câu hỏi thảo luận"
            startAdornment={<Search className="size-3.5" aria-hidden="true" />}
            endAdornment={
              isRefreshing ? (
                <Progress.Circular size="sm" ariaLabel="Đang tìm kiếm" />
              ) : searchQuery ? (
                <ButtonPrimitive
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="inline-flex items-center justify-center size-6 rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </ButtonPrimitive>
              ) : undefined
            }
            className="h-9"
          />
        </div>
        <Button
          type="button"
          variant="filled"
          size="sm"
          shape="square"
          onClick={() => setIsCreateModalOpen(true)}
          className="h-9 shrink-0 gap-1"
        >
          <Plus className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Đặt câu hỏi</span>
        </Button>
      </div>

      {/* Row 2: Slim 3-Tab Segmented Resolution Filter (Course-level Studio Q&A only) */}
      {isCourseLevelQna && (
        <div
          role="tablist"
          aria-label="Lọc theo trạng thái giải đáp"
          className="grid grid-cols-3 p-1 rounded-xl bg-surface-container-low border border-outline-variant/40 gap-1"
        >
          {FILTER_OPTIONS.map((opt) => {
            const isActive = resolutionFilter === opt.value;
            return (
              <ButtonPrimitive
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setResolutionFilter(opt.value)}
                className={cn(
                  "h-7 px-2 rounded-lg text-xs transition duration-150 cursor-pointer truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  isActive
                    ? "bg-surface-container-lowest text-on-surface font-semibold shadow-2xs"
                    : "text-on-surface-variant hover:text-on-surface font-medium",
                )}
              >
                {opt.label}
              </ButtonPrimitive>
            );
          })}
        </div>
      )}

      {/* Threads List (Master-Detail Cards) */}
      {threads.length === 0 ? (
        <EmptyState
          variant="embedded"
          size="sm"
          icon={<MessageSquare className="size-5" aria-hidden="true" />}
          title={hasActiveFilters ? "Không tìm thấy câu hỏi phù hợp" : "Chưa có câu hỏi nào"}
          description={
            hasActiveFilters
              ? "Thử thay đổi từ khóa hoặc chọn lại trạng thái giải đáp."
              : "Hãy đặt câu hỏi đầu tiên nếu bạn có thắc mắc trong bài học này."
          }
          action={
            hasActiveFilters ? (
              <Button
                type="button"
                variant="outlined"
                size="sm"
                shape="square"
                onClick={() => {
                  setSearchQuery("");
                  setDebouncedSearchQuery("");
                  setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
                }}
              >
                Xóa bộ lọc
              </Button>
            ) : (
              <Button
                type="button"
                variant="tonal"
                size="sm"
                shape="square"
                onClick={() => setIsCreateModalOpen(true)}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>Đặt câu hỏi</span>
              </Button>
            )
          }
        />
      ) : (
        <div className="w-full space-y-2.5">
          {threads.map((thread) => {
            const isThreadAuthor = Boolean(currentUserId && thread.authorUserId === currentUserId);
            const canDeleteThread = isThreadAuthor || isCourseStaffOrAdmin;
            const isTarget = targetThreadId === thread.id;
            const threadSolved = isThreadSolved(thread);
            const compactDate = formatCompactForumDate(thread.createdAt);
            const officialReply = thread.replies.find((r) => r.isStaffAnswer);
            const hasTopStatusBadges = Boolean(isTarget || thread.isStaffPinned || threadSolved);

            return (
              <article
                key={thread.id}
                id={`thread-${thread.id}`}
                className={cn(
                  "w-full group rounded-2xl border bg-surface-container-lowest p-3.5 space-y-2.5 shadow-2xs transition duration-150",
                  isTarget
                    ? "border-primary ring-2 ring-primary/25 bg-primary-container/10"
                    : "border-outline-variant/55 hover:border-outline-variant/90 hover:shadow-xs",
                )}
              >
                {/* Top Meta Row */}
                <div className="flex items-center justify-between gap-2 min-h-5">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    {isTarget && (
                      <Badge variant="primary" size="sm">
                        Từ thông báo
                      </Badge>
                    )}
                    {thread.isStaffPinned && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-warning-text">
                        <Pin className="size-3 shrink-0" aria-hidden="true" />
                        <span>Đã ghim</span>
                      </span>
                    )}
                    {threadSolved && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-success/10 text-success text-xs font-semibold">
                        <Check className="size-3 shrink-0" aria-hidden="true" />
                        <span>Đã giải đáp</span>
                      </span>
                    )}
                    {!hasTopStatusBadges && (
                      <span className="text-xs font-medium text-on-surface-variant truncate">
                        {thread.authorName}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {(isThreadAuthor || canDeleteThread) && (
                      <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-150">
                        {isThreadAuthor && (
                          <ButtonPrimitive
                            type="button"
                            onClick={() => startEditThread(thread)}
                            className="inline-flex items-center justify-center size-6 rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/70 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                            title="Chỉnh sửa câu hỏi"
                            aria-label="Chỉnh sửa câu hỏi"
                          >
                            <Pencil className="size-3" aria-hidden="true" />
                          </ButtonPrimitive>
                        )}
                        {canDeleteThread && (
                          <ButtonPrimitive
                            type="button"
                            onClick={() => handleDeleteThread(thread.id)}
                            className="inline-flex items-center justify-center size-6 rounded-md text-on-surface-variant hover:text-destructive hover:bg-destructive/10 focus-visible:text-destructive focus-visible:bg-destructive/10 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
                            title="Xóa câu hỏi"
                            aria-label="Xóa câu hỏi"
                          >
                            <Trash2 className="size-3" aria-hidden="true" />
                          </ButtonPrimitive>
                        )}
                      </div>
                    )}
                    {compactDate && (
                      <time
                        dateTime={thread.createdAt}
                        title={formatForumDateTime(thread.createdAt)}
                        className="text-xs text-on-surface-variant/80 tabular-nums"
                      >
                        {compactDate}
                      </time>
                    )}
                  </div>
                </div>

                {/* Clickable Question Title */}
                <ButtonPrimitive
                  type="button"
                  onClick={() => openThreadDetail(thread)}
                  className="block text-left w-full cursor-pointer group/title rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <h4 className="font-semibold text-on-surface text-sm leading-snug line-clamp-2 text-pretty group-hover/title:text-primary transition-colors">
                    {thread.title}
                  </h4>
                </ButtonPrimitive>

                {/* Compact Official Reply Preview OR Question Excerpt */}
                {officialReply ? (
                  <ButtonPrimitive
                    type="button"
                    onClick={() => openThreadDetail(thread)}
                    className="block w-full text-left border-l-3 border-primary bg-surface-container-low/70 hover:bg-surface-container-low rounded-r-lg px-3 py-2 space-y-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <div className="flex items-center gap-1 text-xs font-semibold text-on-surface min-w-0">
                      <Check className="size-3 text-primary shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {`${formatForumRoleName(officialReply.authorRole)} · ${officialReply.authorName}`}
                      </span>
                    </div>
                    <p className="text-xs text-on-surface-variant leading-relaxed line-clamp-2 text-pretty">
                      {officialReply.content}
                    </p>
                  </ButtonPrimitive>
                ) : thread.content ? (
                  <p className="text-xs text-on-surface-variant leading-relaxed line-clamp-2 text-pretty">
                    {thread.content}
                  </p>
                ) : null}

                {/* Footer: Upvote Chip + Reply Count + Detail Link */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ButtonPrimitive
                      type="button"
                      onClick={() => handleVote(thread.id, !thread.isUpvotedByMe)}
                      title={thread.isUpvotedByMe ? "Bỏ đánh dấu hữu ích" : "Đánh dấu hữu ích"}
                      aria-label={thread.isUpvotedByMe ? "Bỏ đánh dấu hữu ích" : "Đánh dấu hữu ích"}
                      aria-pressed={thread.isUpvotedByMe}
                      className={cn(
                        "inline-flex items-center gap-1 h-6 px-2 rounded-md text-xs font-semibold tabular-nums transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                        thread.isUpvotedByMe
                          ? "bg-primary-container text-primary"
                          : "bg-surface-container-low text-on-surface-variant hover:bg-surface-container hover:text-on-surface",
                      )}
                    >
                      <ChevronUp className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{thread.upvoteCount}</span>
                    </ButtonPrimitive>

                    <ButtonPrimitive
                      type="button"
                      onClick={() => openThreadDetail(thread)}
                      className="inline-flex items-center gap-1 text-xs text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                    >
                      <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="tabular-nums">{`${thread.replies.length} phản hồi`}</span>
                    </ButtonPrimitive>
                  </div>

                  <ButtonPrimitive
                    type="button"
                    onClick={() => openThreadDetail(thread)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
                  >
                    <span>Xem chi tiết</span>
                    <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
                  </ButtonPrimitive>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create Question Dialog */}
      <Dialog.Root
        open={isCreateModalOpen}
        onOpenChange={(open) => {
          setIsCreateModalOpen(open);
        }}
      >
        <Dialog.Content>
          <form onSubmit={handleCreateThread} className="space-y-4">
            <Dialog.Header>
              <Dialog.Title>Đặt câu hỏi thảo luận</Dialog.Title>
              <Dialog.Description>
                Nêu rõ thắc mắc của bạn để giảng viên và các học viên khác hỗ trợ nhanh nhất.
              </Dialog.Description>
            </Dialog.Header>

            <div className="space-y-3">
              <Input
                type="text"
                label="Tiêu đề câu hỏi"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Đặt câu hỏi thảo luận cho bài học này…"
                required
              />
              <Textarea
                label="Mô tả chi tiết (tùy chọn)"
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Cung cấp thêm ngữ cảnh, đoạn mã hoặc lỗi bạn gặp phải…"
                rows={4}
              />
            </div>

            <Dialog.Footer>
              <Button
                type="button"
                variant="text"
                shape="square"
                onClick={() => setIsCreateModalOpen(false)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant="filled"
                shape="square"
                disabled={submitting || !newTitle.trim()}
              >
                {submitting ? "Đang đăng…" : "Đăng thảo luận"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>

      {/* Edit Question Dialog */}
      <Dialog.Root
        open={Boolean(editingThreadId)}
        onOpenChange={(open) => {
          if (!open) setEditingThreadId(null);
        }}
      >
        <Dialog.Content>
          <form onSubmit={handleUpdateThread} className="space-y-4">
            <Dialog.Header>
              <Dialog.Title>Chỉnh sửa câu hỏi</Dialog.Title>
            </Dialog.Header>

            <div className="space-y-3">
              <Input
                type="text"
                label="Tiêu đề câu hỏi"
                value={editThreadTitle}
                onChange={(e) => setEditThreadTitle(e.target.value)}
                required
              />
              <Textarea
                label="Mô tả chi tiết (tùy chọn)"
                value={editThreadContent}
                onChange={(e) => setEditThreadContent(e.target.value)}
                rows={4}
              />
            </div>

            <Dialog.Footer>
              <Button
                type="button"
                variant="text"
                shape="square"
                onClick={() => setEditingThreadId(null)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                variant="filled"
                shape="square"
                disabled={submittingEditThread || !editThreadTitle.trim()}
              >
                {submittingEditThread ? "Đang lưu…" : "Lưu thay đổi"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>

      {/* Thread Detail Modal */}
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
            <Button variant="destructive" onClick={executeDeleteThread} disabled={isDeletingThread}>
              {isDeletingThread ? "Đang xóa…" : "Xóa bài viết"}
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
            <Button variant="destructive" onClick={executeDeleteReply} disabled={isDeletingReply}>
              {isDeletingReply ? "Đang xóa…" : "Xóa phản hồi"}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
