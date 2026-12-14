"use client";

import { usePageAction } from "@/lib/ai_page_actions";

import { useEffect, useState, useCallback, useRef, useMemo, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  MessageSquare,
  Plus,
  ChevronUp,
  ChevronDown,
  Reply,
  AlertTriangle,
  BookOpen,
  Pin,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  MessageCircle,
  Megaphone,
  X,
} from "lucide-react";
import { getRpcClient } from "@/lib/connect_client";
import { cn } from "@/lib/utils";
import {
  ForumService,
  ThreadResolutionFilter,
  type ForumThread,
  type ForumReply,
} from "@/gen/forum/v1/forum_pb";
import { CatalogService } from "@/gen/catalog/v1/catalog_pb";
import { LearningService } from "@/gen/learning/v1/learning_pb";
import { Dialog } from "@/components/ui/Dialog";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Surface } from "@/components/ui/Surface";
import { Progress } from "@/components/ui/Progress";
import { Badge } from "@/components/ui/Badge";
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
import { Select } from "@/components/ui/Select";

interface ForumCourseItem {
  id: string;
  title: string;
}

export interface ForumWorkspaceProps {
  mode?: "learner" | "studio";
  fixedCourseId?: string;
}

function ForumWorkspaceContent({ mode = "learner", fixedCourseId }: ForumWorkspaceProps) {
  const isStudioMode = mode === "studio";
  const isCourseLocked = Boolean(fixedCourseId);
  const locale = "vi";
  const toast = useToast();
  const searchParams = useSearchParams();
  const urlCourseId = fixedCourseId || searchParams?.get("courseId") || "";
  const urlThreadId = searchParams?.get("threadId") || "";

  const [courses, setCourses] = useState<ForumCourseItem[]>([]);
  const [coursesLoading, setCoursesLoading] = useState<boolean>(true);
  const [teachingCourseIds, setTeachingCourseIds] = useState<Set<string>>(new Set());
  const [selectedCourseId, setSelectedCourseId] = useState<string>(() => urlCourseId || "ALL");
  const effectiveSelectedCourseId = fixedCourseId || selectedCourseId;
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>("");
  const [resolutionFilter, setResolutionFilter] = useState<ThreadResolutionFilter>(
    ThreadResolutionFilter.UNSPECIFIED,
  );
  const [threads, setThreads] = useState<ForumThread[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef<boolean>(false);
  const fetchSeqRef = useRef<number>(0);

  // Status Filter State (Interactive Discussion KPI Strip)
  type ForumStatusFilter = "ALL" | "UNANSWERED" | "ANSWERED";
  const [statusFilter, setStatusFilter] = useState<ForumStatusFilter>("ALL");

  const forumKpis = useMemo(() => {
    const total = threads.length;
    let unanswered = 0;
    let answered = 0;
    let totalReplies = 0;

    for (const thread of threads) {
      totalReplies += thread.replies.length;
      const r = (thread.authorRole || "").toUpperCase();
      const isStaffThread =
        r.includes("INSTRUCTOR") ||
        r.includes("GIẢNG VIÊN") ||
        r === "2" ||
        r.includes("TA") ||
        r === "3" ||
        r.includes("ADMIN");
      const titleLower = thread.title.trim().toLowerCase();
      const isAnnouncement =
        titleLower.startsWith("[thông báo]") ||
        titleLower.startsWith("[thong bao]") ||
        titleLower.startsWith("[announcement]");
      const hasStaffAnswer = isThreadSolved(thread);

      if (hasStaffAnswer) {
        answered++;
      } else if (!isStaffThread && !isAnnouncement) {
        unanswered++;
      }
    }

    const totalQuestions = unanswered + answered;
    const resolvedRate = totalQuestions > 0 ? Math.round((answered / totalQuestions) * 100) : 0;

    return {
      total,
      unanswered,
      answered,
      totalReplies,
      resolvedRate,
    };
  }, [threads]);

  const filteredThreads = useMemo(() => {
    if (statusFilter === "UNANSWERED") {
      return threads.filter((thread) => {
        const r = (thread.authorRole || "").toUpperCase();
        const isStaffThread =
          r.includes("INSTRUCTOR") ||
          r.includes("GIẢNG VIÊN") ||
          r === "2" ||
          r.includes("TA") ||
          r === "3" ||
          r.includes("ADMIN");
        const titleLower = thread.title.trim().toLowerCase();
        const isAnnouncement =
          titleLower.startsWith("[thông báo]") ||
          titleLower.startsWith("[thong bao]") ||
          titleLower.startsWith("[announcement]");
        return !isStaffThread && !isAnnouncement && !isThreadSolved(thread);
      });
    }
    if (statusFilter === "ANSWERED") {
      return threads.filter((thread) => isThreadSolved(thread));
    }
    return threads;
  }, [threads, statusFilter]);

  const { userId: authUserId, isStaff: isStaffOrAdmin, isSuperAdmin, isAuthenticated } = useAuth();
  const currentUserId = authUserId || "";

  const isCourseModerator = useCallback(
    (courseId: string) => {
      if (isSuperAdmin) return true;
      if (!courseId) return false;
      return teachingCourseIds.has(courseId);
    },
    [isSuperAdmin, teachingCourseIds],
  );

  // New Thread Form State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newCourseId, setNewCourseId] = useState("");
  const [submittingThread, setSubmittingThread] = useState(false);

  // Thread Edit State
  const [editingThread, setEditingThread] = useState<ForumThread | null>(null);
  const [editThreadTitle, setEditThreadTitle] = useState("");
  const [editThreadContent, setEditThreadContent] = useState("");
  const [submittingEditThread, setSubmittingEditThread] = useState(false);

  // Reply Form State: threadId -> content
  const [replyInputs, setReplyInputs] = useState<Record<string, string>>({});
  const [submittingReply, setSubmittingReply] = useState<Record<string, boolean>>({});
  const [activeReplyBoxIds, setActiveReplyBoxIds] = useState<Record<string, boolean>>({});

  // Reply Edit State
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [editReplyContent, setEditReplyContent] = useState("");
  const [submittingEditReply, setSubmittingEditReply] = useState(false);

  // Active Expanded Thread IDs
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({});

  // In-flight voting requests state
  const [votingPostIds, setVotingPostIds] = useState<Set<string>>(new Set());

  // Delete confirmations state
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null);
  const [isDeletingThread, setIsDeletingThread] = useState(false);
  const [isDeletingReply, setIsDeletingReply] = useState(false);

  usePageAction({
    id: "search-forum-threads",
    label: "Tìm kiếm bài viết thảo luận trong diễn đàn theo từ khóa",
    policy: "auto",
    paramsHint: "Từ khóa tiêu đề hoặc nội dung thảo luận",
    run: (value) => {
      const next = (value ?? "").trim();
      setSearchQuery(next);
      setDebouncedSearchQuery(next);
      return next
        ? `Đã tìm kiếm diễn đàn với từ khóa "${next}".`
        : "Đã xóa từ khóa tìm kiếm diễn đàn.";
    },
  });

  usePageAction({
    id: "filter-forum-course",
    label: "Lọc thảo luận diễn đàn theo khóa học (ALL hoặc tên/ID khóa học)",
    policy: "auto",
    enabled: !fixedCourseId && courses.length > 0,
    paramsHint: "ALL hoặc tên/ID khóa học",
    run: (value) => {
      const raw = (value ?? "").trim();
      if (!raw || raw.toUpperCase() === "ALL") {
        setSelectedCourseId("ALL");
        return "Đã hiển thị thảo luận của tất cả khóa học.";
      }
      const lower = raw.toLowerCase();
      const matched = courses.find(
        (c) => c.id.toLowerCase() === lower || c.title.toLowerCase().includes(lower),
      );
      if (!matched) {
        throw new Error(`Không tìm thấy khóa học khớp "${raw}".`);
      }
      setSelectedCourseId(matched.id);
      return `Đã lọc thảo luận theo khóa học "${matched.title}".`;
    },
  });

  usePageAction({
    id: "filter-forum-status",
    label: "Lọc thảo luận diễn đàn theo trạng thái giải đáp (ALL / UNANSWERED / ANSWERED)",
    policy: "auto",
    paramsHint: "ALL | UNANSWERED | ANSWERED",
    run: (value) => {
      const next = (value || "").trim().toUpperCase();
      if (!next || next === "ALL") {
        setStatusFilter("ALL");
        setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
        return "Đã hiển thị toàn bộ bài viết thảo luận.";
      }
      if (next === "UNANSWERED" || next === "UNSOLVED") {
        setStatusFilter("UNANSWERED");
        setResolutionFilter(ThreadResolutionFilter.UNSOLVED);
        return "Đã lọc các câu hỏi chưa có giải đáp.";
      }
      if (next === "ANSWERED" || next === "SOLVED") {
        setStatusFilter("ANSWERED");
        setResolutionFilter(ThreadResolutionFilter.SOLVED);
        return "Đã lọc các câu hỏi đã được giải đáp.";
      }
      throw new Error("Trạng thái lọc diễn đàn không hợp lệ (ALL, UNANSWERED hoặc ANSWERED).");
    },
  });

  usePageAction({
    id: "open-create-forum-thread",
    label: "Mở hộp thoại tạo bài viết / đặt câu hỏi thảo luận mới",
    policy: "auto",
    enabled: isAuthenticated && courses.length > 0,
    run: () => {
      if (fixedCourseId) {
        setNewCourseId(fixedCourseId);
      } else if (selectedCourseId !== "ALL") {
        setNewCourseId(selectedCourseId);
      } else if (courses[0]) {
        setNewCourseId(courses[0].id);
      }
      setShowCreateModal(true);
      return "Đã mở hộp thoại tạo bài viết thảo luận mới.";
    },
  });

  // Fetch Accessible Courses (Enrolled for learners, Teaching for instructors, All for Super Admins)
  useEffect(() => {
    let cancelled = false;

    async function fetchAccessibleCourses() {
      try {
        const catalogClient = getRpcClient(CatalogService);
        const teachingSet = new Set<string>();
        const combinedMap = new Map<string, ForumCourseItem>();

        if (fixedCourseId) {
          try {
            const detailRes = await catalogClient.getCourseDetail({ idOrSlug: fixedCourseId });
            if (detailRes.course) {
              combinedMap.set(detailRes.course.id, {
                id: detailRes.course.id,
                title: detailRes.course.title,
              });
              if (isStudioMode) {
                teachingSet.add(detailRes.course.id);
              }
            }
          } catch (err) {
            console.error("Error fetching fixed course detail for forum:", err);
          }
        } else if (isSuperAdmin) {
          const res = await catalogClient.listCourses({});
          res.courses.forEach((c) => {
            combinedMap.set(c.id, { id: c.id, title: c.title });
          });
        } else {
          // 1. Fetch Enrolled Courses (Learner mode only; Studio mode strictly scopes to teaching/assisting courses)
          if (!isStudioMode && (isAuthenticated || authUserId)) {
            try {
              const learningClient = getRpcClient(LearningService);
              const enrolledRes = await learningClient.listMyEnrolledCourses({});
              enrolledRes.courses.forEach((c) => {
                combinedMap.set(c.courseId, { id: c.courseId, title: c.courseTitle });
              });
            } catch (err) {
              console.error("Error fetching enrolled courses for forum:", err);
            }
          }

          // 2. Fetch Teaching / Assisting Courses if logged in
          if (isAuthenticated || authUserId) {
            try {
              const teachingRes = await catalogClient.listInstructorCourses({ pageSize: 100 });
              teachingRes.courses.forEach((c) => {
                teachingSet.add(c.id);
                combinedMap.set(c.id, { id: c.id, title: c.title });
              });
            } catch (err) {
              console.error("Error fetching instructor courses for forum:", err);
            }
          }
        }

        if (!cancelled) {
          const accessibleCourses = Array.from(combinedMap.values());
          setCourses(accessibleCourses);
          setTeachingCourseIds(teachingSet);
          if (fixedCourseId) {
            setNewCourseId(fixedCourseId);
          } else if (accessibleCourses.length > 0) {
            setNewCourseId((prev) =>
              prev && combinedMap.has(prev) ? prev : accessibleCourses[0].id,
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Error fetching accessible courses for forum:", err);
        }
      } finally {
        if (!cancelled) {
          setCoursesLoading(false);
        }
      }
    }

    fetchAccessibleCourses();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, authUserId, isSuperAdmin, isStaffOrAdmin, isStudioMode, fixedCourseId]);

  // Debounce search query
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

  // Fetch Forum Threads
  const fetchThreadsRef = useRef<() => Promise<void>>(async () => {});
  const [selectedModalThreadId, setSelectedModalThreadId] = useState<string | null>(null);
  const [modalThreadSnapshot, setModalThreadSnapshot] = useState<ForumThread | null>(null);
  const selectedModalThreadIdRef = useRef<string | null>(null);
  const lastSyncedUrlCourseIdRef = useRef<string>(urlCourseId);
  const lastAutoOpenedThreadIdRef = useRef<string>("");

  useEffect(() => {
    selectedModalThreadIdRef.current = selectedModalThreadId;
  }, [selectedModalThreadId]);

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
      setError(null);
      try {
        const client = getRpcClient(ForumService);
        const res = await client.listThreads({
          courseId: effectiveSelectedCourseId === "ALL" ? "" : effectiveSelectedCourseId,
          itemId: "",
          searchQuery: debouncedSearchQuery,
          resolutionFilter,
        });
        if (!cancelled && seq === fetchSeqRef.current) {
          hasLoadedOnceRef.current = true;
          const scopedThreads =
            isStudioMode &&
            !isCourseLocked &&
            !isSuperAdmin &&
            effectiveSelectedCourseId === "ALL" &&
            teachingCourseIds.size > 0
              ? res.threads.filter((th) => teachingCourseIds.has(th.courseId))
              : res.threads;
          setThreads(scopedThreads);
          const activeModalId = selectedModalThreadIdRef.current;
          if (activeModalId) {
            const matched = scopedThreads.find((t) => t.id === activeModalId);
            if (matched) {
              setModalThreadSnapshot(matched);
            }
          }
          const initialExpanded: Record<string, boolean> = {};
          scopedThreads.forEach((th) => {
            initialExpanded[th.id] = true;
          });
          setExpandedThreads((prev) => ({ ...initialExpanded, ...prev }));
        }
      } catch (err: unknown) {
        if (!cancelled && seq === fetchSeqRef.current) {
          console.error("Failed to load forum threads:", err);
          const msg = err instanceof Error ? err.message : "Có lỗi xảy ra";
          setError(msg);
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
  }, [
    effectiveSelectedCourseId,
    debouncedSearchQuery,
    resolutionFilter,
    isStudioMode,
    isCourseLocked,
    isSuperAdmin,
    teachingCourseIds,
  ]);

  useEffect(() => {
    if (urlCourseId && urlCourseId !== lastSyncedUrlCourseIdRef.current) {
      lastSyncedUrlCourseIdRef.current = urlCourseId;
      const timer = setTimeout(() => {
        setSelectedCourseId(urlCourseId);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [urlCourseId]);

  useEffect(() => {
    if (
      urlThreadId &&
      urlThreadId !== lastAutoOpenedThreadIdRef.current &&
      !loading &&
      threads.length > 0
    ) {
      const target = threads.find((t) => t.id === urlThreadId);
      if (!target) return;
      lastAutoOpenedThreadIdRef.current = urlThreadId;
      const timer = setTimeout(() => {
        setStatusFilter("ALL");
        setModalThreadSnapshot(target);
        setSelectedModalThreadId(urlThreadId);
        setExpandedThreads((prev) => ({ ...prev, [urlThreadId]: true }));
        const el = document.getElementById(`thread-${urlThreadId}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [urlThreadId, loading, threads]);

  const fetchThreads = useCallback(() => fetchThreadsRef.current(), []);

  // Handle Create Thread
  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || submittingThread) return;

    setSubmittingThread(true);
    try {
      const client = getRpcClient(ForumService);
      const targetCourseId =
        fixedCourseId ||
        newCourseId ||
        (effectiveSelectedCourseId === "ALL" ? "" : effectiveSelectedCourseId) ||
        (courses[0]?.id ?? "course-web-dev");

      await client.createThread({
        courseId: targetCourseId,
        itemId: "",
        title: newTitle,
        content: newContent,
      });

      setNewTitle("");
      setNewContent("");
      setShowCreateModal(false);
      toast.success(
        locale === "vi" ? "Đã đăng chủ đề thảo luận mới!" : "New discussion thread created!",
      );
      const shouldResetCourse =
        Boolean(selectedCourseId) &&
        selectedCourseId !== "ALL" &&
        selectedCourseId !== targetCourseId;
      const willRefetchFromEffect =
        Boolean(debouncedSearchQuery) ||
        resolutionFilter !== ThreadResolutionFilter.UNSPECIFIED ||
        shouldResetCourse;

      setStatusFilter("ALL");
      setSearchQuery("");
      if (willRefetchFromEffect) {
        setDebouncedSearchQuery("");
        setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
        if (shouldResetCourse) {
          setSelectedCourseId("ALL");
        }
      } else {
        fetchThreads();
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    } finally {
      setSubmittingThread(false);
    }
  };

  // Handle Edit Thread
  const openEditThreadModal = (thread: ForumThread) => {
    setEditingThread(thread);
    setEditThreadTitle(thread.title);
    setEditThreadContent(thread.content);
  };

  const handleUpdateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingThread || !editThreadTitle.trim()) return;

    setSubmittingEditThread(true);
    try {
      const client = getRpcClient(ForumService);
      await client.updateThread({
        threadId: editingThread.id,
        title: editThreadTitle,
        content: editThreadContent,
      });
      setEditingThread(null);
      toast.success("Bài viết đã được cập nhật!");
      fetchThreads();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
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
      toast.success("Bài viết đã được xóa!");
      fetchThreads();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    } finally {
      setIsDeletingThread(false);
      setDeletingThreadId(null);
    }
  };

  // Handle Post Reply
  const handlePostReply = async (threadId: string) => {
    const content = replyInputs[threadId] || "";
    if (!content.trim()) return;

    setSubmittingReply((prev) => ({ ...prev, [threadId]: true }));
    try {
      const client = getRpcClient(ForumService);

      await client.postReply({
        threadId,
        content,
      });

      setReplyInputs((prev) => ({ ...prev, [threadId]: "" }));
      setActiveReplyBoxIds((prev) => ({ ...prev, [threadId]: false }));
      toast.success(locale === "vi" ? "Đã gửi câu phản hồi!" : "Reply posted successfully!");
      fetchThreads();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    } finally {
      setSubmittingReply((prev) => ({ ...prev, [threadId]: false }));
    }
  };

  // Handle Edit Reply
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
      toast.success("Phản hồi đã được cập nhật!");
      fetchThreads();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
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
      toast.success("Phản hồi đã được xóa!");
      fetchThreads();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Có lỗi xảy ra");
    } finally {
      setIsDeletingReply(false);
      setDeletingReplyId(null);
    }
  };

  // Handle Upvote with Optimistic UI Update
  const handleVote = async (postId: string, isUpvote: boolean) => {
    if (votingPostIds.has(postId)) return;
    setVotingPostIds((prev) => new Set(prev).add(postId));

    setThreads((prevThreads) => prevThreads.map((th) => applyOptimisticVoteToThread(th, postId)));
    setModalThreadSnapshot((prev) => (prev ? applyOptimisticVoteToThread(prev, postId) : null));

    try {
      const client = getRpcClient(ForumService);
      const res = await client.votePost({ postId, isUpvote });

      setThreads((prevThreads) =>
        prevThreads.map((th) => applyVoteCountToThread(th, postId, res.updatedUpvoteCount)),
      );
      setModalThreadSnapshot((prev) =>
        prev ? applyVoteCountToThread(prev, postId, res.updatedUpvoteCount) : null,
      );
    } catch (err) {
      console.error("Failed to vote post:", err);
      fetchThreads();
    } finally {
      setVotingPostIds((prev) => {
        const next = new Set(prev);
        next.delete(postId);
        return next;
      });
    }
  };

  const handlePinStaffAnswer = async (replyId: string) => {
    try {
      const client = getRpcClient(ForumService);
      await client.pinStaffAnswer({ replyId });
      setModalThreadSnapshot((prev) => (prev ? pinReplyInThreadSnapshot(prev, replyId) : null));
      toast.success("Đã cập nhật trạng thái ghim câu trả lời!");
      fetchThreads();
    } catch (err: unknown) {
      console.error("Failed to pin staff answer:", err);
      toast.error(err instanceof Error ? err.message : "Không thể ghim câu trả lời.");
    }
  };

  const handleTogglePinThread = async (thread: ForumThread) => {
    try {
      const client = getRpcClient(ForumService);
      await client.pinThread({
        threadId: thread.id,
        isPinned: !thread.isStaffPinned,
      });
      toast.success(
        thread.isStaffPinned
          ? "Đã bỏ ghim bài viết khỏi đầu diễn đàn!"
          : "Đã ghim bài viết lên đầu diễn đàn!",
      );
      fetchThreads();
    } catch (err: unknown) {
      console.error("Failed to pin/unpin thread:", err);
      toast.error(
        err instanceof Error ? err.message : "Không thể thay đổi trạng thái ghim bài viết.",
      );
    }
  };

  const toggleThreadExpand = (threadId: string) => {
    setExpandedThreads((prev) => ({ ...prev, [threadId]: !prev[threadId] }));
  };

  return (
    <>
      <main
        className={
          isStudioMode
            ? "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 w-full space-y-5"
            : "max-w-6xl mx-auto px-6 py-10 w-full"
        }
      >
        {/* Header */}
        {isStudioMode ? (
          <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="size-5 text-primary shrink-0" aria-hidden="true" />
                <h1 className="text-xl font-black text-foreground tracking-tight">
                  {isCourseLocked ? "Hỏi đáp & Điều phối Thảo luận" : "Hỏi đáp Lớp học"}
                </h1>
              </div>
              <p className="text-xs text-muted-foreground">
                {isCourseLocked
                  ? "Trả lời thắc mắc của học viên, ghim câu trả lời chuẩn và quản lý các chủ đề thảo luận trong khóa học này."
                  : "Theo dõi và giải đáp thắc mắc của học viên trên tất cả các khóa học bạn giảng dạy hoặc hỗ trợ trợ giảng."}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="filled"
                size="sm"
                onClick={() => {
                  setShowCreateModal(true);
                }}
              >
                <Plus aria-hidden="true" className="size-4" />
                <span>{"Tạo chủ đề mới"}</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8 border-b border-border pb-6">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-semibold uppercase tracking-wider mb-3">
                <MessageSquare aria-hidden="true" className="size-3.5" />
                Diễn đàn Học tập LMS AI
              </div>
              <h1 className="text-3xl font-extrabold text-foreground text-balance">
                {"Diễn đàn Thảo luận Cộng đồng"}
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                {"Nơi trao đổi thắc mắc, chia sẻ kinh nghiệm học tập cùng Giảng viên và Học viên."}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Button
                variant="filled"
                size="md"
                onClick={() => {
                  setShowCreateModal(true);
                }}
              >
                <Plus aria-hidden="true" className="size-4" />
                {"Tạo chủ đề thảo luận mới"}
              </Button>
            </div>
          </div>
        )}

        {/* Discussion KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-6">
          {/* Card 1: Tổng chủ đề */}
          <ButtonPrimitive
            type="button"
            onClick={() => setStatusFilter("ALL")}
            className={cn(
              "p-4 rounded-2xl border text-left transition cursor-pointer relative overflow-hidden group",
              statusFilter === "ALL"
                ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                : "bg-card border-border hover:border-primary/40 hover:bg-muted/40",
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Tổng chủ đề
              </span>
              <MessageSquare className="size-4 text-primary" aria-hidden="true" />
            </div>
            <div className="text-2xl font-black text-foreground">{forumKpis.total}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Tất cả cuộc hội thoại</div>
          </ButtonPrimitive>

          {/* Card 2: Cần giải đáp */}
          <ButtonPrimitive
            type="button"
            onClick={() => setStatusFilter("UNANSWERED")}
            className={cn(
              "p-4 rounded-2xl border text-left transition cursor-pointer relative overflow-hidden group",
              statusFilter === "UNANSWERED"
                ? "bg-destructive/10 border-destructive ring-2 ring-destructive/20 shadow-xs"
                : "bg-card border-border hover:border-destructive/40 hover:bg-destructive/5",
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-destructive uppercase tracking-wider flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-destructive animate-pulse" />
                Cần giải đáp
              </span>
              <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
            </div>
            <div className="text-2xl font-black text-destructive">{forumKpis.unanswered}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Chưa có phản hồi từ GV</div>
          </ButtonPrimitive>

          {/* Card 3: Đã giải đáp */}
          <ButtonPrimitive
            type="button"
            onClick={() => setStatusFilter("ANSWERED")}
            className={cn(
              "p-4 rounded-2xl border text-left transition cursor-pointer relative overflow-hidden group",
              statusFilter === "ANSWERED"
                ? "bg-success/10 border-success ring-2 ring-success/20 shadow-xs"
                : "bg-card border-border hover:border-success/40 hover:bg-success/5",
            )}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-success uppercase tracking-wider">
                Đã giải đáp
              </span>
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
            </div>
            <div className="text-2xl font-black text-success">{forumKpis.answered}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Đã có lời giải chính thức</div>
          </ButtonPrimitive>

          {/* Card 4: Lượt trao đổi */}
          <div className="p-4 rounded-2xl border bg-card border-border">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Lượt trao đổi
              </span>
              <MessageCircle className="size-4 text-primary" aria-hidden="true" />
            </div>
            <div className="text-2xl font-black text-foreground">{forumKpis.totalReplies}</div>
            <div className="text-xs text-muted-foreground mt-0.5">Phản hồi & bình luận</div>
          </div>

          {/* Card 5: Tỷ lệ giải đáp */}
          <div className="p-4 rounded-2xl border bg-card border-border">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Tỷ lệ giải đáp
              </span>
              <Sparkles className="size-4 text-warning-text" aria-hidden="true" />
            </div>
            <div className="text-2xl font-black text-foreground">{forumKpis.resolvedRate}%</div>
            <div className="mt-2 w-full bg-muted rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-primary h-full transition-[width,background-color] duration-500"
                style={{ width: `${forumKpis.resolvedRate}%` }}
              />
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <Surface variant="container" shape="2xl" padding="sm" className="mb-6 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {!isCourseLocked ? (
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">
                  {"Khóa học"}:
                </span>
                <Select
                  value={effectiveSelectedCourseId}
                  onValueChange={(val) => {
                    if (val) setSelectedCourseId(val as string);
                  }}
                >
                  <Select.Trigger className="w-full sm:w-72">
                    <Select.Value placeholder="Tất cả khóa học">
                      {(() => {
                        if (!effectiveSelectedCourseId || effectiveSelectedCourseId === "ALL") {
                          return "Tất cả khóa học";
                        }
                        const c = courses.find((course) => course.id === effectiveSelectedCourseId);
                        return c ? c.title : "Tất cả khóa học";
                      })()}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="ALL">{"Tất cả khóa học"}</Select.Item>
                    {courses.map((c) => (
                      <Select.Item key={c.id} value={c.id}>
                        {c.title}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
            ) : (
              <div className="text-xs font-semibold text-muted-foreground">
                Thảo luận trong khóa học này
              </div>
            )}

            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {statusFilter !== "ALL" && (
                <Button
                  type="button"
                  variant="outlined"
                  size="xs"
                  onClick={() => setStatusFilter("ALL")}
                >
                  <span>
                    Đang lọc:{" "}
                    <strong>
                      {statusFilter === "UNANSWERED" ? "Cần giải đáp" : "Đã giải đáp"}
                    </strong>
                  </span>
                  <X className="size-3.5" aria-hidden="true" />
                </Button>
              )}
              <span>
                {"Hiển thị "}
                <span className="font-bold text-foreground">{filteredThreads.length}</span>
                {" / "}
                {threads.length}
                {" chủ đề"}
              </span>
            </div>
          </div>

          <ForumSearchAndFilterBar
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            resolutionFilter={resolutionFilter}
            onResolutionChange={(next) => {
              setResolutionFilter(next);
              if (statusFilter !== "ALL") setStatusFilter("ALL");
            }}
            isSearching={isRefreshing}
          />
        </Surface>

        {/* Content */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="bg-card border border-border rounded-2xl p-6 animate-pulse">
                <div className="h-6 bg-muted rounded w-2/3 mb-4" />
                <div className="h-4 bg-muted rounded w-1/3 mb-4" />
                <div className="h-12 bg-muted rounded" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="bg-destructive/10 border border-destructive/20 text-destructive p-6 rounded-2xl text-center">
            <p className="font-semibold">{error}</p>
          </div>
        ) : !coursesLoading && courses.length === 0 && threads.length === 0 && !isCourseLocked ? (
          <div className="text-center py-16 bg-card rounded-2xl border border-border p-8 space-y-4">
            <BookOpen aria-hidden="true" className="size-12 text-primary mx-auto mb-3" />
            <h3 className="text-lg font-bold text-foreground">
              {isStudioMode ? "Bạn chưa phụ trách khóa học nào" : "Bạn chưa tham gia khóa học nào"}
            </h3>
            <p className="text-muted-foreground font-medium max-w-md mx-auto text-sm">
              {isStudioMode
                ? "Các câu hỏi và thảo luận từ học viên trong các khóa học bạn giảng dạy sẽ xuất hiện tại đây."
                : "Diễn đàn thảo luận được phân chia theo từng khóa học để đảm bảo tính tập trung và quyền riêng tư lớp học. Vui lòng đăng ký tham gia khóa học để bắt đầu trao đổi cùng Giảng viên."}
            </p>
            <div>
              <Link href={isStudioMode ? "/studio/courses" : "/courses"}>
                <Button variant="filled" size="md">
                  {isStudioMode ? "Quản lý khóa học" : "Khám phá khóa học"}
                </Button>
              </Link>
            </div>
          </div>
        ) : threads.length === 0 ? (
          <div className="text-center py-16 bg-card rounded-2xl border border-border p-8 space-y-3">
            <MessageSquare aria-hidden="true" className="size-12 text-muted-foreground mx-auto" />
            {Boolean(debouncedSearchQuery) ||
            resolutionFilter !== ThreadResolutionFilter.UNSPECIFIED ||
            (!isCourseLocked &&
              effectiveSelectedCourseId !== "" &&
              effectiveSelectedCourseId !== "ALL") ? (
              <>
                <p className="text-muted-foreground font-medium">
                  {"Không tìm thấy chủ đề phù hợp."}
                </p>
                <Button
                  type="button"
                  variant="outlined"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedSearchQuery("");
                    setResolutionFilter(ThreadResolutionFilter.UNSPECIFIED);
                    if (!isCourseLocked) {
                      setSelectedCourseId("ALL");
                    }
                  }}
                >
                  Xóa bộ lọc
                </Button>
              </>
            ) : (
              <p className="text-muted-foreground font-medium">
                {isStudioMode
                  ? "Chưa có câu hỏi thảo luận nào. Bạn có thể tạo chủ đề mới để mở trao đổi với học viên."
                  : "Chưa có chủ đề thảo luận nào. Hãy là người đầu tiên đặt câu hỏi!"}
              </p>
            )}
          </div>
        ) : filteredThreads.length === 0 ? (
          <div className="text-center py-16 bg-card rounded-2xl border border-border p-8 space-y-3">
            <CheckCircle2 aria-hidden="true" className="size-12 text-success mx-auto" />
            <h3 className="text-base font-bold text-foreground">
              {statusFilter === "UNANSWERED"
                ? "Tuyệt vời! Không có chủ đề nào đang chờ giải đáp"
                : "Không có chủ đề nào phù hợp với bộ lọc này"}
            </h3>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              {statusFilter === "UNANSWERED"
                ? "Tất cả các câu hỏi của học viên đều đã được Giảng viên và Ban quản trị phản hồi đầy đủ."
                : "Bạn có thể chuyển lại bộ lọc sang Tất cả chủ đề để xem toàn bộ trao đổi."}
            </p>
            <Button variant="outlined" size="sm" onClick={() => setStatusFilter("ALL")}>
              Xem tất cả chủ đề
            </Button>
          </div>
        ) : (
          <div className="space-y-6">
            {filteredThreads.map((thread) => {
              const isExpanded = expandedThreads[thread.id] ?? true;
              const isThreadAuthor = Boolean(
                currentUserId && thread.authorUserId === currentUserId,
              );
              const canDeleteThread = isThreadAuthor || isCourseModerator(thread.courseId);
              const isTargetThread = urlThreadId === thread.id;
              const threadSolved = isThreadSolved(thread);

              return (
                <div
                  key={thread.id}
                  id={`thread-${thread.id}`}
                  className={cn(
                    "bg-surface-container-low text-on-surface rounded-2xl border p-6 transition duration-300",
                    isTargetThread
                      ? "border-primary ring-4 ring-primary/40 bg-primary/5 shadow-md"
                      : "border-outline-variant/40 hover:border-primary/40",
                  )}
                >
                  {/* Thread Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-2 min-w-0">
                        {isTargetThread && (
                          <Badge variant="primary" size="sm" className="gap-1">
                            <Pin className="size-3" aria-hidden="true" />
                            <span>Bài thảo luận mục tiêu</span>
                          </Badge>
                        )}
                        {thread.isStaffPinned && (
                          <Badge variant="warning" size="sm">
                            GHIM
                          </Badge>
                        )}
                        {threadSolved && <ForumSolvedBadge />}
                        {Boolean(
                          thread.title.trim().toLowerCase().startsWith("[thông báo]") ||
                          thread.title.trim().toLowerCase().startsWith("[thong bao]") ||
                          (thread.authorRole || "").toUpperCase().includes("INSTRUCTOR"),
                        ) && (
                          <Badge variant="primary" size="sm" className="gap-1">
                            <Megaphone className="size-3" aria-hidden="true" />
                            <span>Thông báo GV</span>
                          </Badge>
                        )}
                        {!isCourseLocked &&
                          (() => {
                            const courseObj = courses.find((c) => c.id === thread.courseId);
                            const courseTitle = courseObj?.title || thread.courseId;
                            if (!courseTitle) return null;
                            return (
                              <ButtonPrimitive
                                type="button"
                                onClick={() => setSelectedCourseId(thread.courseId)}
                                title={`Lọc chỉ xem khóa học: ${courseTitle}`}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-xs font-semibold cursor-pointer hover:opacity-85 transition-opacity max-w-full"
                              >
                                <BookOpen className="size-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{courseTitle}</span>
                              </ButtonPrimitive>
                            );
                          })()}
                        <span className="text-xs font-medium text-muted-foreground">
                          Bởi{" "}
                          <strong className="text-foreground">
                            {thread.authorName || "Thành viên LMS"}
                          </strong>{" "}
                          ({formatForumRoleName(thread.authorRole)})
                        </span>
                        <span className="text-muted-foreground/40">•</span>
                        <span className="text-xs text-muted-foreground">
                          {new Date(thread.createdAt).toLocaleString(
                            locale === "vi" ? "vi-VN" : "en-US",
                          )}
                        </span>
                        {thread.isEdited && (
                          <span className="text-xs text-warning-text font-medium italic">
                            {"(Đã chỉnh sửa)"}
                          </span>
                        )}

                        <div className="ml-auto flex items-center gap-1">
                          {isCourseModerator(thread.courseId) && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => handleTogglePinThread(thread)}
                              title={
                                thread.isStaffPinned
                                  ? "Bỏ ghim bài viết này"
                                  : "Ghim bài viết lên đầu diễn đàn"
                              }
                            >
                              <Pin
                                className={cn(
                                  "size-3.5",
                                  thread.isStaffPinned && "fill-warning text-warning-text",
                                )}
                              />
                              <span>{thread.isStaffPinned ? "Bỏ ghim" : "Ghim"}</span>
                            </Button>
                          )}
                          {isThreadAuthor && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => openEditThreadModal(thread)}
                            >
                              {"Sửa"}
                            </Button>
                          )}
                          {canDeleteThread && (
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => handleDeleteThread(thread.id)}
                            >
                              {"Xóa"}
                            </Button>
                          )}
                        </div>
                      </div>

                      <ButtonPrimitive
                        type="button"
                        onClick={() => {
                          setModalThreadSnapshot(thread);
                          setSelectedModalThreadId(thread.id);
                        }}
                        className="text-left w-full cursor-pointer group/title"
                        title="Bấm để mở rộng xem thảo luận riêng"
                      >
                        <h2 className="text-xl font-bold text-foreground leading-snug group-hover/title:text-primary transition-colors text-left">
                          {thread.title}
                        </h2>
                      </ButtonPrimitive>
                    </div>

                    {/* Upvote Button */}
                    <ButtonPrimitive
                      type="button"
                      onClick={() => handleVote(thread.id, true)}
                      aria-label="Tăng điểm thảo luận"
                      className={cn(
                        "group inline-flex flex-col items-center justify-center px-3.5 py-2.5 rounded-xl min-w-13.5 border transition-colors cursor-pointer",
                        thread.isUpvotedByMe
                          ? "bg-primary text-on-primary border-primary"
                          : "bg-surface text-on-surface border-input hover:bg-surface-container-high",
                      )}
                    >
                      <ChevronUp
                        aria-hidden="true"
                        className={cn(
                          "size-4 transition-transform duration-[200ms] ease-m3-emphasized group-hover:-translate-y-0.5",
                          thread.isUpvotedByMe
                            ? "text-primary-foreground"
                            : "text-muted-foreground group-hover:text-primary",
                        )}
                      />
                      <span className="text-xs font-extrabold mt-1 tracking-tight">
                        {thread.upvoteCount}
                      </span>
                    </ButtonPrimitive>
                  </div>

                  {/* Toggle Replies View */}
                  <div className="flex items-center justify-between border-t border-border pt-4 mt-4">
                    <Button variant="text" size="xs" onClick={() => toggleThreadExpand(thread.id)}>
                      <span>
                        {isExpanded
                          ? "Ẩn phản hồi"
                          : `Xem tất cả (${thread.replies.length}) phản hồi`}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn("size-3.5 transition-transform", isExpanded && "rotate-180")}
                      />
                    </Button>
                  </div>

                  {/* Replies List */}
                  {isExpanded && (
                    <div className="mt-4 space-y-4 border-l-2 border-border pl-4 md:pl-6 pt-2">
                      {[...thread.replies]
                        .sort((a, b) => {
                          if (Boolean(a.isStaffAnswer) !== Boolean(b.isStaffAnswer)) {
                            return a.isStaffAnswer ? -1 : 1;
                          }
                          return 0;
                        })
                        .map((reply) => {
                          const isReplyAuthor = Boolean(
                            currentUserId && reply.authorUserId === currentUserId,
                          );
                          const canDeleteReply =
                            isReplyAuthor || isCourseModerator(thread.courseId);
                          const isEditingThisReply = editingReplyId === reply.id;

                          return (
                            <div
                              key={reply.id}
                              className={cn(
                                "p-4 rounded-xl text-sm transition-colors border",
                                reply.isStaffAnswer
                                  ? "bg-warning/10 border-warning/20"
                                  : "bg-muted/50 border-border",
                              )}
                            >
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-semibold text-foreground">
                                    {reply.authorName || "Thành viên LMS"}
                                  </span>
                                  {reply.isStaffAnswer && (
                                    <Badge variant="warning" size="sm">
                                      BQT
                                    </Badge>
                                  )}
                                  <span className="text-xs text-muted-foreground">
                                    ({formatForumRoleName(reply.authorRole)})
                                  </span>
                                  {reply.isEdited && (
                                    <span className="text-xs text-warning-text font-medium italic">
                                      {"(Đã chỉnh sửa)"}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {isReplyAuthor && (
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      onClick={() => startEditReply(reply)}
                                    >
                                      {"Sửa"}
                                    </Button>
                                  )}
                                  {canDeleteReply && (
                                    <Button
                                      variant="ghost"
                                      size="xs"
                                      onClick={() => handleDeleteReply(reply.id)}
                                    >
                                      {"Xóa"}
                                    </Button>
                                  )}

                                  {isCourseModerator(thread.courseId) && (
                                    <Button
                                      variant={reply.isStaffAnswer ? "tonal" : "outlined"}
                                      size="xs"
                                      onClick={() => handlePinStaffAnswer(reply.id)}
                                    >
                                      {reply.isStaffAnswer
                                        ? "Bỏ ghim câu trả lời"
                                        : "Ghim câu trả lời"}
                                    </Button>
                                  )}

                                  <Button
                                    variant={reply.isUpvotedByMe ? "filled" : "outlined"}
                                    size="xs"
                                    onClick={() => handleVote(reply.id, true)}
                                  >
                                    <ChevronUp aria-hidden="true" className="size-3.5" />
                                    <span className="font-bold">{reply.upvoteCount}</span>
                                  </Button>
                                </div>
                              </div>

                              {isEditingThisReply ? (
                                <div className="mt-2 space-y-2">
                                  <Textarea
                                    value={editReplyContent}
                                    onChange={(e) => setEditReplyContent(e.target.value)}
                                    rows={3}
                                  />
                                  <div className="flex justify-end gap-2">
                                    <Button
                                      variant="text"
                                      size="xs"
                                      onClick={() => setEditingReplyId(null)}
                                    >
                                      {"Hủy"}
                                    </Button>
                                    <Button
                                      variant="filled"
                                      size="xs"
                                      onClick={() => handleUpdateReply(reply.id)}
                                      disabled={submittingEditReply || !editReplyContent.trim()}
                                    >
                                      {"Lưu thay đổi"}
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <p className="text-foreground leading-relaxed whitespace-pre-line">
                                  {reply.content}
                                </p>
                              )}
                            </div>
                          );
                        })}

                      {/* Reply Input Form */}
                      <div className="pt-2">
                        {!activeReplyBoxIds[thread.id] && !(replyInputs[thread.id] || "").trim() ? (
                          <ButtonPrimitive
                            type="button"
                            onClick={() =>
                              setActiveReplyBoxIds((prev) => ({ ...prev, [thread.id]: true }))
                            }
                            className="w-full inline-flex items-center justify-start text-xs font-medium text-muted-foreground bg-muted hover:bg-muted/80 rounded-xl p-3 group border border-input cursor-pointer transition-colors"
                          >
                            <Reply
                              aria-hidden="true"
                              className="size-4 mr-2 text-muted-foreground group-hover:text-primary transition-colors"
                            />
                            <span>{"Nội dung thắc mắc hoặc thảo luận chi tiết…"}</span>
                          </ButtonPrimitive>
                        ) : (
                          <div className="space-y-2">
                            <Textarea
                              value={replyInputs[thread.id] || ""}
                              onChange={(e) =>
                                setReplyInputs((prev) => ({ ...prev, [thread.id]: e.target.value }))
                              }
                              placeholder={"Nội dung thắc mắc hoặc thảo luận chi tiết…"}
                              rows={3}
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="text"
                                size="xs"
                                onClick={() => {
                                  setActiveReplyBoxIds((prev) => ({ ...prev, [thread.id]: false }));
                                  setReplyInputs((prev) => ({ ...prev, [thread.id]: "" }));
                                }}
                              >
                                {"Hủy"}
                              </Button>
                              <Button
                                variant="filled"
                                size="xs"
                                onClick={() => handlePostReply(thread.id)}
                                disabled={
                                  submittingReply[thread.id] ||
                                  !(replyInputs[thread.id] || "").trim()
                                }
                              >
                                {"Đăng bài"}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal Create New Thread */}
      <Dialog.Root open={showCreateModal} onOpenChange={(open) => setShowCreateModal(open)}>
        <Dialog.Content size="lg">
          <Dialog.Header>
            <Dialog.Title>{"Tạo chủ đề thảo luận mới"}</Dialog.Title>
          </Dialog.Header>
          <form onSubmit={handleCreateThread} className="space-y-4 pt-2">
            {!isCourseLocked && (
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  {"Khóa học"}
                </label>
                <Select
                  value={newCourseId}
                  onValueChange={(val) => {
                    if (val) setNewCourseId(val as string);
                  }}
                >
                  <Select.Trigger className="w-full">
                    <Select.Value placeholder="Chọn khóa học">
                      {courses.find((c) => c.id === newCourseId)?.title || newCourseId}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    {courses.map((c) => (
                      <Select.Item key={c.id} value={c.id}>
                        {c.title}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
            )}

            <Input
              label="Tiêu đề *"
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={"Tiêu đề chủ đề…"}
            />

            <Textarea
              label="Nội dung"
              rows={4}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder={"Nội dung thắc mắc hoặc thảo luận chi tiết…"}
            />

            <Dialog.Footer>
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() => setShowCreateModal(false)}
              >
                {"Hủy"}
              </Button>
              <Button
                type="submit"
                variant="filled"
                size="sm"
                disabled={submittingThread || !newTitle.trim()}
              >
                {"Đăng bài"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>

      {/* Modal Edit Thread */}
      <Dialog.Root
        open={Boolean(editingThread)}
        onOpenChange={(open) => {
          if (!open) setEditingThread(null);
        }}
      >
        <Dialog.Content size="lg">
          <Dialog.Header>
            <Dialog.Title>{"Chỉnh sửa bài viết"}</Dialog.Title>
          </Dialog.Header>
          <form onSubmit={handleUpdateThread} className="space-y-4 pt-2">
            <Input
              label="Tiêu đề *"
              type="text"
              required
              value={editThreadTitle}
              onChange={(e) => setEditThreadTitle(e.target.value)}
            />

            <Textarea
              label="Nội dung"
              rows={4}
              value={editThreadContent}
              onChange={(e) => setEditThreadContent(e.target.value)}
            />

            <Dialog.Footer>
              <Button type="button" variant="text" size="sm" onClick={() => setEditingThread(null)}>
                {"Hủy"}
              </Button>
              <Button
                type="submit"
                variant="filled"
                size="sm"
                disabled={submittingEditThread || !editThreadTitle.trim()}
              >
                {"Lưu thay đổi"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog.Root>

      {/* Thread Detail Modal (Facebook Post Style) */}
      <ThreadDetailModal
        isOpen={Boolean(selectedModalThreadId)}
        onClose={() => {
          setSelectedModalThreadId(null);
          setModalThreadSnapshot(null);
        }}
        thread={threads.find((t) => t.id === selectedModalThreadId) ?? modalThreadSnapshot}
        currentUserId={currentUserId}
        isStaffOrAdmin={Boolean(
          selectedModalThreadId &&
          isCourseModerator(threads.find((t) => t.id === selectedModalThreadId)?.courseId || ""),
        )}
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
        onTogglePinThread={(threadId) => {
          const t = threads.find((x) => x.id === threadId);
          if (t) handleTogglePinThread(t);
        }}
        isNotificationTarget={urlThreadId === selectedModalThreadId}
      />

      {/* Confirm Dialog Delete Thread */}
      <Dialog.Root
        open={Boolean(deletingThreadId)}
        onOpenChange={(open) => {
          if (!open) setDeletingThreadId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Icon icon={<AlertTriangle className="size-6 text-error" aria-hidden="true" />} />
          <Dialog.Header>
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
              Xóa bài viết
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>

      {/* Confirm Dialog Delete Reply */}
      <Dialog.Root
        open={Boolean(deletingReplyId)}
        onOpenChange={(open) => {
          if (!open) setDeletingReplyId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Icon icon={<AlertTriangle className="size-6 text-error" aria-hidden="true" />} />
          <Dialog.Header>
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
              Xóa phản hồi
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </>
  );
}

export function ForumWorkspace(props: ForumWorkspaceProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center text-muted-foreground">
          <div className="flex items-center gap-3">
            <Progress.Circular size="sm" />
            <span aria-live="polite">Đang tải thảo luận…</span>
          </div>
        </div>
      }
    >
      <ForumWorkspaceContent {...props} />
    </Suspense>
  );
}
