"use client";

import { useCallback, useEffect, useMemo, useRef, useState, Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import {
  CatalogService,
  type Course,
  type LearningItem,
  type InVideoQuiz,
} from "@/gen/catalog/v1/catalog_pb";
import {
  LearningService,
  type LearningProgress,
  type PersonalNote,
} from "@/gen/learning/v1/learning_pb";
import { CertificateService } from "@/gen/certificate/v1/certificate_pb";
import { VideoPlayer } from "@/components/player/VideoPlayer";
import type { UniversalVideoRef } from "@/components/player/UniversalVideoPlayer";
import { LearnSidebarWorkspace, type SidebarTab } from "@/components/player/sidebar";
import { ThemeToggle } from "@/components/providers/ThemeToggle";
import { LanguageToggle } from "@/components/providers/LanguageToggle";
import { useAuth } from "@/components/providers/AuthProvider";
import { UserMenu } from "@/components/layout/UserMenu";
import { CourseCompletionModal } from "@/components/course/CourseCompletionModal";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { useMyOrganizationsQuery, usePaymentAccessQuery } from "@/lib/query_hooks";
import { playbackTimeStore } from "@/lib/playback_time_store";
import { CourseSyllabusDrawer } from "@/components/player/sidebar/CourseSyllabusDrawer";
import { CourseSyllabusMiniRail } from "@/components/player/sidebar/CourseSyllabusMiniRail";
import { StreakBadge } from "@/components/player/StreakBadge";
import { useStudyTracker } from "@/lib/hooks/useStudyTracker";
import { useVideoPositionTracker } from "@/lib/hooks/useVideoPositionTracker";
import { formatTime } from "@/components/player/ai/utils";
import {
  getCachedVideoPosition,
  getResumableSnapshotForItem,
  resolveMergedVideoPosition,
  VIDEO_RESUME_MIN_SECONDS,
  type VideoPositionEntry,
  type VideoResumeSnapshot,
} from "@/lib/video_position_cache";
import {
  findLearningItemById,
  getLockedItemNotice,
  isCourseItemLocked,
  isCourseWeekUnlocked,
  isGradedLearningItem,
  resolveInitialSidebarTab,
  type PlayerSidebarTab,
  type ResponsivePanelState,
} from "@/lib/player_initial_state";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { useToast } from "@/components/ui/Toast";
import { Menu, Sparkles, X, CheckCircle2, ChevronRight } from "lucide-react";

interface CoursePlayerClientProps {
  initialCourse?: Course | null;
  initialProgress?: LearningProgress | null;
  initialNotes?: PersonalNote[];
  initialVideoPositions?: Record<string, VideoPositionEntry>;
  initialPaymentAccess?: { hasPaidAccess: boolean; accessReason: string } | null;
  initialActiveItemId?: string | null;
  initialLockNotice?: string;
  initialHydrated?: boolean;
  initialFetchedAt?: number;
}

function isCourseStaffMember(targetCourse: Course | null, userId: string | null): boolean {
  if (!userId || !targetCourse) return false;
  return (
    targetCourse.ownerId === userId ||
    (targetCourse.coInstructorIds || []).includes(userId) ||
    (targetCourse.taIds || []).includes(userId)
  );
}

function isOrgOwnerForCourse(
  orgs: ReadonlyArray<{ id?: string; slug?: string; roleInOrg?: string; status?: string }>,
  organizationId?: string,
): boolean {
  if (!organizationId || organizationId === "partner_community") return false;
  return orgs.some((org) => {
    if (org.id !== organizationId && org.slug !== organizationId) return false;
    const status = (org.status || "ACTIVE").trim().toUpperCase();
    if (status !== "ACTIVE") return false;
    const tokens = new Set(
      (org.roleInOrg || "").trim().toUpperCase().replace(/-/g, "_").split("_").filter(Boolean),
    );
    return tokens.has("OWNER");
  });
}

function CoursePlayerContent({
  initialCourse,
  initialProgress,
  initialNotes,
  initialVideoPositions,
  initialPaymentAccess,
  initialActiveItemId,
  initialLockNotice,
  initialHydrated = false,
  initialFetchedAt,
}: CoursePlayerClientProps) {
  const params = useParams();
  const courseId = params?.courseId as string;
  const toast = useToast();
  const queryClient = useQueryClient();

  const { isAuthenticated, isInstructorOrAdmin, isSuperAdmin, userId: authUserId } = useAuth();
  const searchParams = useSearchParams();
  const previewItemId = searchParams?.get("itemId") || searchParams?.get("item") || null;
  const isPreviewRequested = searchParams?.get("preview") === "true";

  const resolvedInitialItem = useMemo(
    () => findLearningItemById(initialCourse ?? null, initialActiveItemId)?.item ?? null,
    [initialCourse, initialActiveItemId],
  );

  const [userId, setUserId] = useState<string>("");

  const [course, setCourse] = useState<Course | null>(initialCourse ?? null);
  const isCourseStaff = isCourseStaffMember(course, authUserId);
  const isForcedPreview = isSuperAdmin || isCourseStaff;
  const { data: myOrgs = [], isLoading: orgsLoading } = useMyOrganizationsQuery({
    enabled: isAuthenticated && isPreviewRequested && !isInstructorOrAdmin && !isCourseStaff,
  });
  const isOrgOwnerReviewer = isOrgOwnerForCourse(myOrgs, course?.organizationId);
  const isPreviewMode =
    isForcedPreview || (isPreviewRequested && (isInstructorOrAdmin || isOrgOwnerReviewer));
  const urlTab = searchParams?.get("tab");
  const urlThreadId = searchParams?.get("threadId");
  const [activeItem, setActiveItem] = useState<LearningItem | null>(resolvedInitialItem);
  const [progress, setProgress] = useState<LearningProgress | null>(initialProgress ?? null);
  const [videoPositionsMap, setVideoPositionsMap] = useState<Record<string, VideoPositionEntry>>(
    () => initialVideoPositions ?? {},
  );
  const [activeResumeSnapshot, setActiveResumeSnapshot] = useState<VideoResumeSnapshot | null>(
    () => {
      if (!resolvedInitialItem || isPreviewMode) return null;
      const isVid = resolvedInitialItem.type === 1 || Boolean(resolvedInitialItem.videoUrl);
      if (!isVid) return null;
      return getResumableSnapshotForItem(
        resolvedInitialItem.id,
        initialVideoPositions?.[resolvedInitialItem.id] ?? null,
        null,
        null,
      );
    },
  );
  const [notes, setNotes] = useState<PersonalNote[]>(() => initialNotes ?? []);
  const [activeTab, setActiveTab] = useState<PlayerSidebarTab>(() =>
    resolveInitialSidebarTab({
      urlTab,
      urlThreadId,
      activeItem: resolvedInitialItem,
      isPreviewMode,
    }),
  );
  const [isQuizActive, setIsQuizActive] = useState(false);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState<ResponsivePanelState>(() =>
    urlThreadId || urlTab ? true : "auto",
  );
  const [isSidebarOpen, setIsSidebarOpen] = useState<ResponsivePanelState>("auto");
  const [isAiWorkspaceExpanded, setIsAiWorkspaceExpanded] = useState(false);
  const [collapsedWeeks, setCollapsedWeeks] = useState<Record<string, boolean>>({});
  const [isInitialReady, setIsInitialReady] = useState<boolean>(
    Boolean(initialHydrated && initialCourse),
  );
  const prevActiveItemIdRef = useRef<string | null>(resolvedInitialItem?.id ?? null);
  const isInitialLoadCompletedRef = useRef(Boolean(initialHydrated && initialCourse));
  const lastTrackedItemIdRef = useRef<string | null>(
    initialHydrated && initialProgress?.lastAccessedItemId
      ? initialProgress.lastAccessedItemId
      : null,
  );
  const hydratedSignatureRef = useRef<string | null>(
    initialHydrated && initialCourse
      ? `${courseId}::${previewItemId ?? ""}::${isPreviewMode}`
      : null,
  );
  const lastInitializedItemIdRef = useRef<string | null>(null);
  const prevToastItemIdRef = useRef<string | null>(null);
  const lastForwardSeekBlockedAtRef = useRef<number>(0);

  const resolvedCourseId = course?.id || courseId;

  const getEffectiveSidebarOpen = useCallback((): boolean => {
    if (isSidebarOpen !== "auto") return isSidebarOpen;
    return typeof window !== "undefined" ? !window.matchMedia("(max-width: 1023px)").matches : true;
  }, [isSidebarOpen]);

  const getEffectivePanelOpen = useCallback((): boolean => {
    if (isPanelOpen !== "auto") return isPanelOpen;
    return typeof window !== "undefined" ? window.matchMedia("(min-width: 1440px)").matches : false;
  }, [isPanelOpen]);

  // Study time tracking with heartbeat and keepalive flush
  useStudyTracker({
    courseId: resolvedCourseId,
    itemId: activeItem?.id || null,
    isVideoPlaying,
    isPreviewMode,
    isEnrolled: Boolean(progress?.enrolledAt),
  });

  // Keep sidebars responsive purely via CSS on initial load ("auto") to prevent SSR->hydration jumps.
  // Only react to dynamic viewport transitions down to mobile (< 1024px) or deep-linked tab changes.
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 1023px)");
    const handleMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsSidebarOpen(false);
        setIsPanelOpen(false);
      }
    };
    mql.addEventListener("change", handleMediaChange);
    return () => mql.removeEventListener("change", handleMediaChange);
  }, []);

  useEffect(() => {
    if (urlThreadId || urlTab) {
      setIsPanelOpen(true);
    }
  }, [urlThreadId, urlTab]);

  // Close mobile syllabus drawer or split panel on Escape key for keyboard accessibility
  useEffect(() => {
    if (isSidebarOpen !== true && isPanelOpen !== true) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && window.innerWidth < 1024) {
        if (isSidebarOpen === true) {
          setIsSidebarOpen(false);
        } else if (isPanelOpen === true) {
          setIsPanelOpen(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSidebarOpen, isPanelOpen]);

  const toggleWeek = (weekId: string) => {
    setCollapsedWeeks((prev) => ({
      ...prev,
      [weekId]: !prev[weekId],
    }));
  };

  const { data: paymentAccess, isLoading: loadingPaymentAccess } = usePaymentAccessQuery(
    resolvedCourseId,
    {
      enabled: Boolean(course && !isPreviewMode && !(isPreviewRequested && orgsLoading)),
      initialData: initialPaymentAccess ?? undefined,
      initialDataUpdatedAt: initialFetchedAt,
    },
  );
  const isPaidAccess = isPreviewMode ? true : (paymentAccess?.hasPaidAccess ?? false);

  const isGradedItem = useCallback((type: number): boolean => {
    return isGradedLearningItem(type);
  }, []);

  const isWeekUnlocked = useCallback(
    (weekIndex: number): boolean => {
      return isCourseWeekUnlocked(course, progress, weekIndex, { isPreviewMode, isPaidAccess });
    },
    [course, progress, isPreviewMode, isPaidAccess],
  );

  const isItemLocked = useCallback(
    (item: { type: number }, weekIndex: number): boolean => {
      return isCourseItemLocked(course, progress, item, weekIndex, { isPreviewMode, isPaidAccess });
    },
    [course, progress, isPreviewMode, isPaidAccess],
  );

  const isItemLockedById = useCallback(
    (itemId: string): boolean => {
      if (isPreviewMode || !course) return false;
      for (let wIdx = 0; wIdx < course.weekModules.length; wIdx += 1) {
        const mod = course.weekModules[wIdx];
        for (const lesson of mod?.lessons ?? []) {
          for (const item of lesson.items ?? []) {
            if (item.id === itemId) {
              return isItemLocked(item, wIdx);
            }
          }
        }
      }
      return false;
    },
    [course, isPreviewMode, isItemLocked],
  );

  useEffect(() => {
    if (course && activeItem && activeItem.id !== prevActiveItemIdRef.current) {
      prevActiveItemIdRef.current = activeItem.id;
      const parentWeek = course.weekModules.find((wm) =>
        wm.lessons.some((l) => l.items.some((i) => i.id === activeItem.id)),
      );
      if (parentWeek) {
        setCollapsedWeeks((prev) => {
          if (prev[parentWeek.id]) {
            const next = { ...prev };
            delete next[parentWeek.id];
            return next;
          }
          return prev;
        });
      }
    }
  }, [activeItem, course]);

  const prevTabBeforeAiRef = useRef<"transcript" | "forum" | "notes" | "deadlines">("transcript");
  const prevPanelOpenBeforeAiRef = useRef<boolean>(true);
  const prevSidebarOpenBeforeExpandRef = useRef<boolean | null>(null);

  const setSidebarExpandState = useCallback(
    (expanded: boolean) => {
      setIsAiWorkspaceExpanded(expanded);
      if (expanded) {
        prevSidebarOpenBeforeExpandRef.current = getEffectiveSidebarOpen();
        setIsSidebarOpen(false);
      } else if (prevSidebarOpenBeforeExpandRef.current !== null) {
        setIsSidebarOpen(prevSidebarOpenBeforeExpandRef.current);
        prevSidebarOpenBeforeExpandRef.current = null;
      }
    },
    [getEffectiveSidebarOpen],
  );

  const handleToggleSidebarExpand = useCallback(() => {
    setSidebarExpandState(!isAiWorkspaceExpanded);
  }, [isAiWorkspaceExpanded, setSidebarExpandState]);

  const handleOpenAiAssistant = () => {
    if (activeTab !== "ai_assistant") {
      prevTabBeforeAiRef.current = activeTab as "transcript" | "forum" | "notes" | "deadlines";
      prevPanelOpenBeforeAiRef.current = getEffectivePanelOpen();
    }
    setActiveTab("ai_assistant");
    setIsPanelOpen(true);
  };

  const handleCloseAiAssistant = () => {
    if (isAiWorkspaceExpanded) {
      setSidebarExpandState(false);
    }
    setActiveTab(prevTabBeforeAiRef.current || "transcript");
    setIsPanelOpen(prevPanelOpenBeforeAiRef.current);
  };

  const handleToggleAiAssistant = () => {
    if (getEffectivePanelOpen() && activeTab === "ai_assistant") {
      handleCloseAiAssistant();
    } else {
      handleOpenAiAssistant();
    }
  };

  const handleTabClick = (tab: "transcript" | "forum" | "notes" | "deadlines" | "ai_assistant") => {
    if (tab === "ai_assistant") {
      handleToggleAiAssistant();
      return;
    }
    if (isAiWorkspaceExpanded) {
      setSidebarExpandState(false);
    }
    if (getEffectivePanelOpen() && activeTab === tab) {
      setIsPanelOpen(false);
    } else {
      setActiveTab(tab);
      setIsPanelOpen(true);
    }
  };

  // AI được hỗ trợ cho học viên đã đăng ký ở các bài học không tính điểm (VIDEO, READING, PRACTICE_QUIZ);
  // tắt hoàn toàn ở GRADED_QUIZ (4), AUTO_GRADED_LAB (5) và PEER_REVIEW (6) để đảm bảo liêm chính học thuật.
  const isAiSupported = Boolean(
    activeItem && !isPreviewMode && ![4, 5, 6].includes(activeItem.type),
  );

  useEffect(() => {
    if (!isAiSupported && activeTab === "ai_assistant") {
      setIsPanelOpen(false);
      setActiveTab("transcript");
    }
  }, [isAiSupported, activeTab]);

  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [certificateId, setCertificateId] = useState<string>("");

  // Video & In-Video Quiz State
  const videoRef = useRef<UniversalVideoRef | HTMLVideoElement | any>(null);
  const maxTimeRef = useRef<number>(0);
  const isMarkingRef = useRef<boolean>(false);
  const markedItemIdsRef = useRef<Set<string>>(new Set());
  // Seek requested from the transcript/AI: ignore stale (pre-seek) player times until the player catches up
  const pendingSeekRef = useRef<{ target: number; expiresAt: number } | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<InVideoQuiz | null>(null);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [answeredQuizTimestamps, setAnsweredQuizTimestamps] = useState<Set<number>>(new Set());

  // Personal Note & Locking State
  const [highlightText, setHighlightText] = useState("");
  const [noteComment, setNoteComment] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [noteError, setNoteError] = useState("");
  const [lockNotice, setLockNotice] = useState(initialLockNotice ?? "");
  const [externalAiPrompt, setExternalAiPrompt] = useState<string | null>(null);
  const isVideoItem = activeItem?.type === 1 || Boolean(activeItem?.videoUrl);
  const isLectureItem = isVideoItem || activeItem?.type === 2;
  const isActiveItemCompleted = Boolean(
    activeItem && progress?.completedItemIds.includes(activeItem.id),
  );
  const restrictForwardSeek = Boolean(isVideoItem && !isPreviewMode && !isActiveItemCompleted);
  const pauseVideoOnHidden = Boolean(isVideoItem && !isPreviewMode);
  const effectiveUserId = userId || authUserId || progress?.userId || "";

  const activeWeekIndex = useMemo(() => {
    if (!course || !activeItem) return -1;
    return course.weekModules.findIndex((wm) =>
      wm.lessons.some((l) => l.items.some((i) => i.id === activeItem.id)),
    );
  }, [course, activeItem]);

  const isActiveItemLocked =
    !isPreviewMode &&
    !loadingPaymentAccess &&
    Boolean(activeItem && activeWeekIndex !== -1 && isItemLocked(activeItem, activeWeekIndex));

  const initialVideoTime =
    activeItem && activeResumeSnapshot && activeResumeSnapshot.itemId === activeItem.id
      ? activeResumeSnapshot.positionSeconds
      : 0;
  const initialVideoMaxWatched =
    activeItem && activeResumeSnapshot && activeResumeSnapshot.itemId === activeItem.id
      ? Math.max(
          activeResumeSnapshot.maxWatchedSeconds,
          activeResumeSnapshot.positionSeconds,
          videoPositionsMap[activeItem.id]?.maxWatchedSeconds ?? 0,
        )
      : activeItem
        ? Math.max(
            videoPositionsMap[activeItem.id]?.maxWatchedSeconds ?? 0,
            videoPositionsMap[activeItem.id]?.positionSeconds ?? 0,
          )
        : 0;
  const initialVideoDuration =
    activeItem && activeResumeSnapshot && activeResumeSnapshot.itemId === activeItem.id
      ? activeResumeSnapshot.durationSeconds
      : 0;

  const handlePositionPersisted = useCallback(
    (
      itemId: string,
      positionSeconds: number,
      durationSeconds: number,
      maxWatchedSeconds: number,
      updatedAt: string,
    ) => {
      setVideoPositionsMap((prev) => ({
        ...prev,
        [itemId]: {
          positionSeconds,
          durationSeconds,
          maxWatchedSeconds: Math.max(
            prev[itemId]?.maxWatchedSeconds ?? 0,
            prev[itemId]?.positionSeconds ?? 0,
            maxWatchedSeconds,
            positionSeconds,
          ),
          updatedAt,
        },
      }));
    },
    [],
  );

  const videoTracker = useVideoPositionTracker({
    userId: effectiveUserId,
    courseId: resolvedCourseId,
    itemId: activeItem?.id || null,
    isVideoItem,
    isVideoPlaying,
    isPreviewMode,
    isItemLocked: isActiveItemLocked,
    initialPositionSeconds: initialVideoTime,
    initialMaxWatchedSeconds: initialVideoMaxWatched,
    initialDurationSeconds: initialVideoDuration,
    onPositionPersisted: handlePositionPersisted,
  });

  const readPlayerMetrics = useCallback(() => {
    const player = videoRef.current as UniversalVideoRef | null;
    const pos = player?.getCurrentTime?.() ?? player?.currentTime ?? playbackTimeStore.get();
    const dur = player?.getDuration?.() ?? player?.duration ?? 0;
    return {
      positionSeconds: Number.isFinite(pos) ? pos : 0,
      durationSeconds: Number.isFinite(dur) ? dur : 0,
    };
  }, []);

  const handleRestartVideoFromBeginning = useCallback(() => {
    if (!activeItem) return;
    const player = videoRef.current as UniversalVideoRef | null;
    const preservedMaxWatched = Math.max(
      maxTimeRef.current,
      player?.getMaxWatchedTime?.() ?? 0,
      initialVideoMaxWatched,
    );
    maxTimeRef.current = preservedMaxWatched;
    pendingSeekRef.current = { target: 0, expiresAt: Date.now() + 2000 };
    playbackTimeStore.set(0);
    setAnsweredQuizTimestamps(new Set());
    setActiveQuiz(null);
    setSelectedOption(null);
    setQuizSubmitted(false);

    const { durationSeconds } = readPlayerMetrics();
    setActiveResumeSnapshot((prev) =>
      prev && prev.itemId === activeItem.id
        ? { ...prev, positionSeconds: 0, maxWatchedSeconds: preservedMaxWatched }
        : prev,
    );
    videoTracker.resetToZero(durationSeconds, preservedMaxWatched);

    if (player) {
      if (typeof player.seekTo === "function") {
        player.seekTo(0);
      } else {
        player.currentTime = 0;
      }
    }
  }, [activeItem, initialVideoMaxWatched, readPlayerMetrics, videoTracker]);

  const selectLearningItem = useCallback(
    (
      item: LearningItem | null,
      positionsOverride?: Record<string, VideoPositionEntry>,
      options?: { isLocked?: boolean },
    ) => {
      setIsVideoPlaying(false);
      if (!item || isPreviewMode || options?.isLocked) {
        setActiveResumeSnapshot(null);
        setActiveItem(item);
        return;
      }
      const itemIsVideo = item.type === 1 || Boolean(item.videoUrl);
      if (!itemIsVideo) {
        setActiveResumeSnapshot(null);
        setActiveItem(item);
        return;
      }
      const sourceMap = positionsOverride ?? videoPositionsMap;
      const snapshot = getResumableSnapshotForItem(
        item.id,
        sourceMap[item.id] ?? null,
        getCachedVideoPosition(effectiveUserId, item.id),
        effectiveUserId,
      );
      setActiveResumeSnapshot(snapshot);
      setActiveItem(item);
    },
    [effectiveUserId, isPreviewMode, videoPositionsMap],
  );

  // Auto-adjust activeTab when activeItem changes if the activeTab is not supported
  useEffect(() => {
    if (!activeItem) return;
    if (activeTab === "transcript" && !isVideoItem) {
      if (isLectureItem) {
        setActiveTab("notes");
      } else {
        setActiveTab("deadlines");
      }
    } else if (activeTab === "notes" && !isLectureItem) {
      setActiveTab("deadlines");
    }
  }, [activeItem, activeTab, isVideoItem, isLectureItem]);

  // Total course items count
  const totalCourseItems =
    course?.weekModules.reduce(
      (acc, wm) => acc + wm.lessons.reduce((lAcc, l) => lAcc + l.items.length, 0),
      0,
    ) || 1;

  // Flatten all course items for Coursera-style Previous / Next navigation
  const allCourseItems = useMemo(() => {
    if (!course) return [];
    const items: LearningItem[] = [];
    course.weekModules.forEach((wm) => {
      wm.lessons.forEach((l) => {
        l.items.forEach((i) => {
          items.push(i);
        });
      });
    });
    return items;
  }, [course]);

  const currentItemIndex = useMemo(() => {
    return allCourseItems.findIndex((i: LearningItem) => i.id === activeItem?.id);
  }, [allCourseItems, activeItem]);

  const prevItem = currentItemIndex > 0 ? allCourseItems[currentItemIndex - 1] : null;

  const nextItem =
    currentItemIndex !== -1 && currentItemIndex < allCourseItems.length - 1
      ? allCourseItems[currentItemIndex + 1]
      : null;

  const activeItemNotes = useMemo(
    () => (activeItem ? notes.filter((n) => n.itemId === activeItem.id) : []),
    [notes, activeItem],
  );

  // Mark Item as Complete
  const handleMarkItemComplete = useCallback(
    async (itemId: string): Promise<boolean> => {
      if (isPreviewMode) {
        console.log("Preview mode: skipping mark item complete logic");
        return false;
      }
      if (!course || !progress || isMarkingRef.current) return false;
      isMarkingRef.current = true;
      try {
        const learningClient = getRpcClient(LearningService);
        const res = await learningClient.markItemComplete({
          courseId: resolvedCourseId,
          itemId,
        });
        if (res.updatedProgress) {
          setProgress(res.updatedProgress);
          if (
            res.updatedProgress.overallProgressPercent >= 100 ||
            res.updatedProgress.completedItemIds.length >= totalCourseItems
          ) {
            setCertificateId("");
            setShowCompletionModal(true);
          }
          return true;
        }
        return Boolean(res.success);
      } catch (err) {
        console.error("Failed to mark item complete:", err);
        return false;
      } finally {
        isMarkingRef.current = false;
      }
    },
    [course, progress, totalCourseItems, resolvedCourseId, isPreviewMode],
  );

  // Load Course & Progress (skip redundant fetch when server already hydrated the exact route state)
  useEffect(() => {
    if (!courseId) return;
    if (isPreviewRequested && !isInstructorOrAdmin && orgsLoading) return;

    let cancelled = false;
    const storedUserId = typeof window !== "undefined" ? localStorage.getItem("user_id") : null;
    const currentSignature = `${courseId}::${previewItemId ?? ""}::${isPreviewMode}`;

    if (hydratedSignatureRef.current === currentSignature) {
      if (storedUserId) {
        setUserId(storedUserId);
      }

      if (!isPreviewMode && course) {
        const resolvedUserId = storedUserId || authUserId || progress?.userId || "";
        const mergedPositionsMap: Record<string, VideoPositionEntry> = { ...videoPositionsMap };
        let hasLocalOverride = false;

        for (const wm of course.weekModules) {
          for (const l of wm.lessons) {
            for (const it of l.items) {
              if (it.type === 1 || it.videoUrl) {
                const dbEntry = videoPositionsMap[it.id] ?? null;
                const merged = resolveMergedVideoPosition(
                  dbEntry,
                  getCachedVideoPosition(resolvedUserId, it.id),
                  { userId: resolvedUserId, itemId: it.id },
                );
                if (
                  merged &&
                  (!dbEntry ||
                    merged.positionSeconds !== dbEntry.positionSeconds ||
                    (merged.maxWatchedSeconds ?? 0) !== (dbEntry.maxWatchedSeconds ?? 0) ||
                    merged.durationSeconds !== dbEntry.durationSeconds)
                ) {
                  mergedPositionsMap[it.id] = merged;
                  hasLocalOverride = true;
                }
              }
            }
          }
        }

        if (hasLocalOverride) {
          setVideoPositionsMap(mergedPositionsMap);
          if (activeItem && (activeItem.type === 1 || activeItem.videoUrl)) {
            lastInitializedItemIdRef.current = null;
            setActiveResumeSnapshot(
              getResumableSnapshotForItem(
                activeItem.id,
                mergedPositionsMap[activeItem.id] ?? null,
                getCachedVideoPosition(resolvedUserId, activeItem.id),
                resolvedUserId,
              ),
            );
          }
        }

        if (progress && progress.overallProgressPercent >= 100) {
          const certClient = getRpcClient(CertificateService);
          certClient
            .getVerifiedCertificate({ courseId: resolvedCourseId })
            .then((certRes) => {
              if (!cancelled && certRes.certificate?.certificateId) {
                setCertificateId(certRes.certificate.certificateId);
              }
            })
            .catch((err: unknown) => {
              if (!cancelled) {
                console.error("Failed to load certificate on load:", err);
              }
            });
        }
      }

      isInitialLoadCompletedRef.current = true;
      setIsInitialReady(true);
      return () => {
        cancelled = true;
      };
    }

    hydratedSignatureRef.current = null;

    async function loadData() {
      if (storedUserId) {
        setUserId(storedUserId);
      }
      try {
        const hasInitialMatch = Boolean(
          initialCourse && (initialCourse.id === courseId || initialCourse.slug === courseId),
        );
        const courseData = hasInitialMatch
          ? initialCourse!
          : ((
              await queryClient.fetchQuery({
                queryKey: ["courseDetail", courseId],
                queryFn: async () => {
                  const catalogClient = getRpcClient(CatalogService);
                  return catalogClient.getCourseDetail({ idOrSlug: courseId });
                },
              })
            )?.course ?? null);
        if (cancelled) return;
        const courseRes = { course: courseData };
        setCourse(courseRes.course ?? null);

        const effectiveIsPreview =
          isSuperAdmin ||
          isCourseStaffMember(courseData, authUserId) ||
          (isPreviewRequested &&
            (isInstructorOrAdmin || isOrgOwnerForCourse(myOrgs, courseData?.organizationId)));

        let finalItem: LearningItem | null = null;

        if (effectiveIsPreview) {
          if (previewItemId && courseRes.course?.weekModules) {
            for (const wm of courseRes.course.weekModules) {
              for (const l of wm.lessons) {
                const found = l.items.find((item) => item.id === previewItemId);
                if (found) {
                  finalItem = found;
                  break;
                }
              }
              if (finalItem) break;
            }
          }
          if (!finalItem) {
            finalItem = courseRes.course?.weekModules[0]?.lessons[0]?.items[0] || null;
          }
          setVideoPositionsMap({});
          setActiveResumeSnapshot(null);
          setActiveItem(finalItem);
          setProgress({
            userId: storedUserId || "preview-user",
            courseId: courseRes.course?.id || courseId,
            overallProgressPercent: 0,
            completedItemIds: [],
            lastResetAt: "",
          } as unknown as LearningProgress);
        } else {
          try {
            const resolvedId = courseRes?.course?.id || courseId;
            const learningClient = getRpcClient(LearningService);
            // Fetch progress and personal notes in parallel instead of a sequential waterfall
            const [progressRes, notesRes] = await Promise.all([
              learningClient.getProgress({
                courseId: resolvedId,
                currentItemId: "",
              }),
              learningClient.listPersonalNotes({ courseId: resolvedId }).catch(() => ({
                notes: [] as PersonalNote[],
              })),
            ]);
            if (cancelled) return;
            const loadedProgress = progressRes.progress ?? null;
            setProgress(loadedProgress);
            setNotes(notesRes.notes);

            const resolvedUserId = storedUserId || authUserId || loadedProgress?.userId || "";
            const dbByItemId: Record<string, VideoPositionEntry> = {};
            for (const vp of progressRes.videoPositions || []) {
              dbByItemId[vp.itemId] = {
                positionSeconds: vp.positionSeconds,
                maxWatchedSeconds: Math.max(vp.maxWatchedSeconds ?? 0, vp.positionSeconds),
                durationSeconds: vp.durationSeconds,
                updatedAt: vp.updatedAt,
              };
            }

            const mergedPositionsMap: Record<string, VideoPositionEntry> = { ...dbByItemId };
            if (courseRes.course?.weekModules) {
              for (const wm of courseRes.course.weekModules) {
                for (const l of wm.lessons) {
                  for (const it of l.items) {
                    if (it.type === 1 || it.videoUrl) {
                      const merged = resolveMergedVideoPosition(
                        dbByItemId[it.id] ?? null,
                        getCachedVideoPosition(resolvedUserId, it.id),
                        { userId: resolvedUserId, itemId: it.id },
                      );
                      if (merged) {
                        mergedPositionsMap[it.id] = merged;
                      }
                    }
                  }
                }
              }
            }
            setVideoPositionsMap(mergedPositionsMap);

            if (previewItemId && courseRes.course?.weekModules) {
              for (const wm of courseRes.course.weekModules) {
                for (const l of wm.lessons) {
                  const found = l.items.find((item) => item.id === previewItemId);
                  if (found) {
                    finalItem = found;
                    break;
                  }
                }
                if (finalItem) break;
              }
            } else if (loadedProgress?.lastAccessedItemId && courseRes.course?.weekModules) {
              const targetId = loadedProgress.lastAccessedItemId;
              for (const wm of courseRes.course.weekModules) {
                for (const l of wm.lessons) {
                  const match = l.items.find((item) => item.id === targetId);
                  if (match) {
                    finalItem = match;
                    break;
                  }
                }
                if (finalItem) break;
              }
            }

            if (!finalItem) {
              finalItem = courseRes.course?.weekModules[0]?.lessons[0]?.items[0] || null;
            }
            if (finalItem && (finalItem.type === 1 || finalItem.videoUrl)) {
              setActiveResumeSnapshot(
                getResumableSnapshotForItem(
                  finalItem.id,
                  mergedPositionsMap[finalItem.id] ?? null,
                  getCachedVideoPosition(resolvedUserId, finalItem.id),
                  resolvedUserId,
                ),
              );
            } else {
              setActiveResumeSnapshot(null);
            }
            setActiveItem(finalItem);

            if (loadedProgress && loadedProgress.overallProgressPercent >= 100) {
              try {
                const certClient = getRpcClient(CertificateService);
                const certRes = await certClient.getVerifiedCertificate({ courseId: resolvedId });
                if (!cancelled && certRes.certificate?.certificateId) {
                  setCertificateId(certRes.certificate.certificateId);
                }
              } catch (err: unknown) {
                console.error("Failed to load certificate on load:", err);
              }
            }
          } catch (err) {
            console.error("Failed to load user progress or notes:", err);
            if (!finalItem) {
              finalItem = courseRes.course?.weekModules[0]?.lessons[0]?.items[0] || null;
            }
            setActiveResumeSnapshot(null);
            setActiveItem(finalItem);
          }
        }
        if (!cancelled) {
          isInitialLoadCompletedRef.current = true;
          setIsInitialReady(true);
        }
      } catch (err) {
        if (!cancelled) {
          console.error("Error loading course player data:", err);
          setIsInitialReady(true);
        }
      }
    }
    loadData();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, previewItemId, isPreviewMode, orgsLoading]);

  // Adjust active item if currently active item is locked (Audit Mode or Locked Week)
  useEffect(() => {
    if (!course || isPreviewMode || loadingPaymentAccess || !progress || !activeItem) return;
    const activeWeekIndex = course.weekModules.findIndex((wm) =>
      wm.lessons.some((l) => l.items.some((i) => i.id === activeItem.id)),
    );
    if (activeWeekIndex !== -1 && isItemLocked(activeItem, activeWeekIndex)) {
      setLockNotice(
        getLockedItemNotice(activeItem, activeWeekIndex, { isPreviewMode, isPaidAccess }),
      );

      let foundUnlocked = null;
      for (let wIdx = 0; wIdx < course.weekModules.length; wIdx++) {
        const wm = course.weekModules[wIdx];
        for (const l of wm.lessons) {
          for (const it of l.items) {
            if (!isItemLocked(it, wIdx)) {
              foundUnlocked = it;
              break;
            }
          }
          if (foundUnlocked) break;
        }
        if (foundUnlocked) break;
      }
      if (foundUnlocked && foundUnlocked.id !== activeItem.id) {
        selectLearningItem(foundUnlocked, undefined, { isLocked: false });
      }
    }
  }, [
    course,
    isPreviewMode,
    loadingPaymentAccess,
    progress,
    isPaidAccess,
    activeItem,
    isGradedItem,
    isItemLocked,
    selectLearningItem,
  ]);

  // Reset / restore playback & in-video quiz state when switching learning items
  const activeItemId = activeItem?.id;
  const restartHandlerRef = useRef(handleRestartVideoFromBeginning);
  const toastRef = useRef(toast);
  useEffect(() => {
    restartHandlerRef.current = handleRestartVideoFromBeginning;
    toastRef.current = toast;
  });

  useEffect(() => {
    if (!activeItemId) return;
    if (lastInitializedItemIdRef.current === activeItemId) return;
    lastInitializedItemIdRef.current = activeItemId;

    if (prevToastItemIdRef.current && prevToastItemIdRef.current !== activeItemId) {
      toastRef.current.dismiss(`video-resume-${prevToastItemIdRef.current}`);
    }

    const resumeSec =
      activeResumeSnapshot && activeResumeSnapshot.itemId === activeItemId
        ? activeResumeSnapshot.positionSeconds
        : 0;
    const resumeMaxWatched =
      activeResumeSnapshot && activeResumeSnapshot.itemId === activeItemId
        ? Math.max(activeResumeSnapshot.maxWatchedSeconds, resumeSec)
        : resumeSec;

    /* eslint-disable react-hooks/set-state-in-effect */
    playbackTimeStore.set(resumeSec);
    maxTimeRef.current = resumeMaxWatched;
    pendingSeekRef.current = null;
    setActiveQuiz(null);
    setSelectedOption(null);
    setQuizSubmitted(false);

    const skippedTimestamps = new Set<number>();
    if (resumeSec >= VIDEO_RESUME_MIN_SECONDS && activeItem?.inVideoQuizzes?.length) {
      for (const quiz of activeItem.inVideoQuizzes) {
        if (quiz.timestampSeconds < resumeSec - 1) {
          skippedTimestamps.add(quiz.timestampSeconds);
        }
      }
    }
    setAnsweredQuizTimestamps(skippedTimestamps);
    /* eslint-enable react-hooks/set-state-in-effect */

    if (resumeSec >= VIDEO_RESUME_MIN_SECONDS) {
      const toastId = `video-resume-${activeItemId}`;
      prevToastItemIdRef.current = activeItemId;
      toastRef.current.info(`Đã tiếp tục từ ${formatTime(resumeSec)}`, {
        id: toastId,
        timeout: 6000,
        action: {
          label: "Xem lại từ đầu",
          onClick: () => {
            toastRef.current.dismiss(toastId);
            restartHandlerRef.current();
          },
        },
      });
    } else {
      prevToastItemIdRef.current = null;
    }
  }, [activeItemId, activeItem, activeResumeSnapshot]);

  // Dismiss any active video player toasts if user navigates away from the player
  useEffect(() => {
    return () => {
      if (prevToastItemIdRef.current) {
        toastRef.current.dismiss(`video-resume-${prevToastItemIdRef.current}`);
      }
      toastRef.current.dismiss("video-seek-blocked");
      toastRef.current.dismiss("video-visibility-paused");
    };
  }, []);

  const handleForwardSeekBlocked = useCallback((maxWatchedSeconds: number) => {
    const now = Date.now();
    if (now - lastForwardSeekBlockedAtRef.current < 2500) {
      return;
    }
    lastForwardSeekBlockedAtRef.current = now;
    const formattedMax = formatTime(Math.floor(Math.max(0, maxWatchedSeconds)));
    toastRef.current.warning(
      `Không thể tua nhanh qua phần chưa xem. Bạn chỉ có thể tua lại tối đa đến mốc ${formattedMax}.`,
      {
        id: "video-seek-blocked",
        timeout: 3500,
      },
    );
  }, []);

  const handlePausedByVisibility = useCallback(() => {
    toastRef.current.info("Video đã tự động tạm dừng khi bạn chuyển sang trang khác.", {
      id: "video-visibility-paused",
      timeout: 3500,
    });
  }, []);

  // Track last accessed learning item in database (only after initial load completes)
  useEffect(() => {
    if (!isInitialLoadCompletedRef.current || !activeItemId || !resolvedCourseId || isPreviewMode) {
      return;
    }
    if (lastTrackedItemIdRef.current === activeItemId) {
      return;
    }
    lastTrackedItemIdRef.current = activeItemId;
    const client = getRpcClient(LearningService);
    client.getProgress({ courseId: resolvedCourseId, currentItemId: activeItemId }).catch(() => {
      // Ignore background tracking failure
    });
  }, [resolvedCourseId, activeItemId, isPreviewMode]);

  // Mark Item as Complete is now moved above useEffect hooks.

  // Video timeupdate handler for In-Video Quiz interruption & Auto Progress Update at 80%
  const handleTimeUpdate = (passedTime?: number) => {
    if (!activeItem) return;

    let currentSeconds = 0;
    if (typeof passedTime === "number" && !isNaN(passedTime)) {
      currentSeconds = passedTime;
    } else if (videoRef.current) {
      currentSeconds = videoRef.current.currentTime || 0;
    }

    // Right after a transcript seek, the player may still report the old position for a short while.
    // Ignore those stale values so the highlight does not jump back to the previous cue.
    const pendingSeek = pendingSeekRef.current;
    if (pendingSeek) {
      const hasCaughtUp = Math.abs(currentSeconds - pendingSeek.target) <= 1.5;
      if (hasCaughtUp || Date.now() > pendingSeek.expiresAt) {
        pendingSeekRef.current = null;
      } else {
        return;
      }
    }

    if (currentSeconds === 0 && maxTimeRef.current > 2) {
      return;
    }

    if (!restrictForwardSeek) {
      if (currentSeconds > maxTimeRef.current) {
        maxTimeRef.current = currentSeconds;
      }
    } else {
      const playerMax = (videoRef.current as UniversalVideoRef | null)?.getMaxWatchedTime?.();
      if (typeof playerMax === "number" && Number.isFinite(playerMax)) {
        maxTimeRef.current = Math.max(maxTimeRef.current, playerMax);
      } else if (
        currentSeconds > maxTimeRef.current &&
        currentSeconds <= maxTimeRef.current + 3.0
      ) {
        maxTimeRef.current = currentSeconds;
      }
    }

    // Keep exact float precision for the playback time to prevent clipping end words in transcripts
    const currentFloat = Math.round(currentSeconds * 100) / 100;
    if (Math.abs(playbackTimeStore.get() - currentFloat) >= 0.1) {
      playbackTimeStore.set(currentFloat);
    }

    const integerTime = Math.floor(currentSeconds);

    const videoDuration =
      (videoRef.current as any)?.getDuration?.() || (videoRef.current as any)?.duration || 0;
    const safeDuration = Number.isFinite(videoDuration) ? videoDuration : 0;
    videoTracker.reportTimeUpdate(currentSeconds, safeDuration, maxTimeRef.current);

    // Auto mark as completed if watched >= 80% of video duration
    const completionProgressSeconds = restrictForwardSeek ? maxTimeRef.current : currentSeconds;
    if (
      safeDuration > 0 &&
      completionProgressSeconds >= safeDuration * 0.8 &&
      !progress?.completedItemIds.includes(activeItem.id) &&
      !markedItemIdsRef.current.has(activeItem.id)
    ) {
      markedItemIdsRef.current.add(activeItem.id);
      handleMarkItemComplete(activeItem.id);
    }

    // Check for In-Video Quiz at current timestamp
    if (activeItem.inVideoQuizzes && activeItem.inVideoQuizzes.length > 0) {
      for (const quiz of activeItem.inVideoQuizzes) {
        if (
          Math.abs(integerTime - quiz.timestampSeconds) <= 1 &&
          !answeredQuizTimestamps.has(quiz.timestampSeconds) &&
          !activeQuiz
        ) {
          if (videoRef.current) {
            videoRef.current.pause();
          }
          setActiveQuiz(quiz);
          setSelectedOption(null);
          setQuizSubmitted(false);
          break;
        }
      }
    }
  };

  // Video seeking handler
  const handleSeeking = () => {
    if (!videoRef.current || !activeItem) return;
  };

  const handleVideoSeeked = useCallback(
    (seekedTime: number) => {
      const rounded = Math.round(seekedTime * 100) / 100;
      playbackTimeStore.set(rounded);
      const { durationSeconds } = readPlayerMetrics();
      const playerMax = (videoRef.current as UniversalVideoRef | null)?.getMaxWatchedTime?.() ?? 0;
      const effectiveMax = Math.max(maxTimeRef.current, playerMax);
      maxTimeRef.current = effectiveMax;
      videoTracker.reportSeeked(seekedTime, durationSeconds, effectiveMax);
    },
    [readPlayerMetrics, videoTracker],
  );

  // Jump to video timestamp from transcript / notes / AI assistant
  const handleSeekVideo = (timestampSeconds: number) => {
    if (restrictForwardSeek) {
      const playerMax = (videoRef.current as UniversalVideoRef | null)?.getMaxWatchedTime?.();
      const maxAllowed =
        typeof playerMax === "number" && Number.isFinite(playerMax)
          ? playerMax
          : maxTimeRef.current;
      if (timestampSeconds > maxAllowed + 0.5) {
        handleForwardSeekBlocked(maxAllowed);
        return;
      }
    }

    // Optimistic update: highlight the target cue immediately instead of waiting for the player to report back
    pendingSeekRef.current = { target: timestampSeconds, expiresAt: Date.now() + 2000 };
    playbackTimeStore.set(timestampSeconds);
    if (videoRef.current) {
      videoRef.current.currentTime = timestampSeconds;
      videoRef.current.play();
    }
  };

  // Submit In-Video Quiz
  const handleQuizSubmit = () => {
    if (selectedOption === null || !activeQuiz) return;
    setQuizSubmitted(true);
  };

  const handleContinueVideo = () => {
    if (activeQuiz) {
      setAnsweredQuizTimestamps((prev) => new Set(prev).add(activeQuiz.timestampSeconds));
      setActiveQuiz(null);
      if (videoRef.current) videoRef.current.play();
    }
  };

  // Save Personal Note
  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingNote || !highlightText.trim() || !activeItem) return;
    setSavingNote(true);
    setNoteError("");
    try {
      const currentSeconds = Math.floor(
        playbackTimeStore.get() || videoRef.current?.currentTime || 0,
      );
      const learningClient = getRpcClient(LearningService);
      const res = await learningClient.savePersonalNote({
        courseId: resolvedCourseId,
        itemId: activeItem.id,
        highlightedText: highlightText,
        noteComment: noteComment,
        timestampSeconds: currentSeconds,
      });
      if (res.note) {
        setNotes((prev) => [res.note!, ...prev]);
        setHighlightText("");
        setNoteComment("");
      }
    } catch (err) {
      console.error("Failed to save note:", err);
      setNoteError("Không thể lưu ghi chú lúc này. Vui lòng thử lại.");
    } finally {
      setSavingNote(false);
    }
  };

  // Delete Personal Note
  const handleDeleteNote = async (noteId: string) => {
    try {
      const learningClient = getRpcClient(LearningService);
      const res = await learningClient.deletePersonalNote({ noteId });
      if (res.success) {
        setNotes((prev) => prev.filter((n) => n.id !== noteId));
      }
    } catch (err) {
      console.error("Failed to delete note:", err);
    }
  };

  // Reset My Deadlines
  const handleResetDeadlines = async () => {
    try {
      const learningClient = getRpcClient(LearningService);
      const res = await learningClient.resetDeadlines({ courseId: resolvedCourseId });
      if (res.updatedProgress) {
        setProgress(res.updatedProgress);
      }
      if (res.success) {
        toast.success("Đã gia hạn thời hạn học tập thành công.");
      } else {
        toast.warning("Bạn chỉ có thể gia hạn thời hạn tối đa 1 lần trong 24 giờ.");
      }
    } catch (err) {
      console.error("Failed to reset deadlines:", err);
      toast.error("Không thể gia hạn lúc này. Vui lòng thử lại sau.");
    }
  };

  // Navigate to Previous Lesson
  const handlePrevLesson = useCallback(() => {
    if (!prevItem) return;
    setLockNotice("");
    selectLearningItem(prevItem);
    setActiveQuiz(null);
  }, [prevItem, selectLearningItem]);

  // Navigate to Next Lesson
  const handleNextLesson = useCallback(() => {
    if (!nextItem || !course) return;
    const nextWeekIndex = course.weekModules.findIndex((wm) =>
      wm.lessons.some((l) => l.items.some((i) => i.id === nextItem.id)),
    );
    if (nextWeekIndex !== -1 && isItemLocked(nextItem, nextWeekIndex)) {
      if (!isPreviewMode && !isPaidAccess && isGradedItem(nextItem.type)) {
        setLockNotice(
          "Tài khoản đang ở chế độ Audit Mode (Miễn phí). Vui lòng nâng cấp Paid Mode hoặc sử dụng mã Enterprise Key / Hỗ trợ tài chính để làm bài kiểm tra tính điểm.",
        );
      } else if (!isPaidAccess && nextWeekIndex > 0) {
        setLockNotice(
          "Tài khoản của bạn đang ở chế độ Audit (Miễn phí). Vui lòng đăng ký LMS AI Plus hoặc mua khóa học để mở khóa từ Tuần 2 trở đi.",
        );
      } else {
        setLockNotice(
          `Bạn cần hoàn thành tất cả các bài học ở Tuần ${nextWeekIndex} để mở khóa Tuần ${nextWeekIndex + 1}.`,
        );
      }
      return;
    }
    setLockNotice("");
    selectLearningItem(nextItem);
    setActiveQuiz(null);
  }, [
    nextItem,
    course,
    isItemLocked,
    isPreviewMode,
    isPaidAccess,
    isGradedItem,
    selectLearningItem,
  ]);

  if (!course || !isInitialReady) {
    return (
      <div
        data-page="learn"
        className="min-h-dvh bg-surface-container-low text-muted-foreground flex items-center justify-center"
      >
        <div className="flex items-center gap-3">
          <div className="size-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span>Đang mở Trình phát bài học…</span>
        </div>
      </div>
    );
  }

  const isAiFocusExpanded =
    isAiWorkspaceExpanded && isPanelOpen === true && activeTab === "ai_assistant";
  const isLeftRailHiddenDesktop = isSidebarOpen === false && isAiFocusExpanded;

  return (
    <div
      data-page="learn"
      className="h-dvh bg-surface-container-low text-on-surface flex flex-col overflow-hidden transition-colors duration-[200ms] ease-m3-emphasized"
    >
      {/* Top Player Navbar - Compact Seamless Borderless Header */}
      <header className="h-12 bg-surface-container-low px-2.5 sm:px-3 flex items-center justify-between flex-shrink-0 relative z-sticky">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          {!isPreviewMode && !isQuizActive && (
            <IconButton
              type="button"
              variant="standard"
              size="xs"
              onClick={() => setIsSidebarOpen(!getEffectiveSidebarOpen())}
              className="lg:hidden size-9 shrink-0"
              title="Mở Lộ trình Bài học"
              aria-label="Mở Lộ trình Bài học"
            >
              <Menu className="size-5" aria-hidden="true" />
            </IconButton>
          )}
          <BrandLogo
            size="sm"
            href={isPreviewMode ? `/studio/courses/${resolvedCourseId}` : "/my-learning"}
          />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3 lg:gap-4">
          {!isPreviewMode &&
            progress &&
            (progress.overallProgressPercent >= 100 ||
              progress.completedItemIds.length >= totalCourseItems) && (
              <Button
                type="button"
                onClick={() => setShowCompletionModal(true)}
                className="px-4 py-1.5 rounded-full bg-warning hover:bg-warning-hover text-warning-foreground font-bold text-xs shadow-xs hover:shadow"
              >
                <CheckCircle2 className="size-4 text-warning-foreground" aria-hidden="true" />
                <span>{"Xem Chứng Chỉ"}</span>
              </Button>
            )}

          {isPreviewMode && (
            <span className="px-3 py-1 rounded-full text-xs font-extrabold uppercase bg-warning/10 text-warning-text border border-warning/20 animate-pulse">
              {"Xem trước học liệu"}
            </span>
          )}

          {!isPreviewMode && <StreakBadge className="hidden sm:inline-flex" />}

          <LanguageToggle />
          <ThemeToggle />

          {/* AI Assistant Icon Button matching ThemeToggle style with colored icon when supported */}
          <Button
            type="button"
            variant="text"
            iconOnly
            disabled={!isAiSupported}
            onClick={handleToggleAiAssistant}
            aria-label="Bật/tắt Trợ lý AI"
            className={`p-2 rounded-full size-9 shrink-0 ${
              !isAiSupported
                ? "text-on-surface-variant/30 opacity-40 cursor-not-allowed"
                : isPanelOpen === true && activeTab === "ai_assistant"
                  ? "bg-primary/15 text-primary"
                  : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/60"
            }`}
            title={
              isAiSupported
                ? "Trợ lý AI Học tập (Socratic)"
                : isPreviewMode
                  ? "Trợ lý AI chưa hỗ trợ ở chế độ xem trước"
                  : [4, 5, 6].includes(activeItem?.type ?? -1)
                    ? "Trợ lý AI tạm khóa trong bài đánh giá tính điểm"
                    : "Trợ lý AI chưa hỗ trợ ở trang này"
            }
          >
            <Sparkles
              className={`size-5 ${isAiSupported ? "text-primary" : "text-on-surface-variant/30"}`}
              aria-hidden="true"
            />
          </Button>

          <UserMenu variant="consumer" />
        </div>
      </header>

      {/* Main Workspace Layout */}
      <div className="flex-1 flex overflow-hidden px-1.5 pb-1.5 pt-0 sm:px-2 sm:pb-2 sm:pt-0 gap-1.5 sm:gap-2 min-w-0">
        {/* Left Sidebar - MD3 Collapsible Floating Surface Container Drawer */}
        {!isPreviewMode && !isQuizActive && (
          <>
            {/* Mobile Backdrop Overlay for Course Syllabus Drawer */}
            {isSidebarOpen === true && (
              <div
                className="fixed inset-0 bg-scrim backdrop-blur-xs z-[60] lg:hidden animate-fade-in"
                onClick={() => setIsSidebarOpen(false)}
                aria-hidden="true"
              />
            )}

            <aside
              inert={isLeftRailHiddenDesktop}
              className={`fixed top-12 bottom-0 left-0 z-[70] w-80 max-w-[85vw] rounded-r-3xl rounded-l-none shadow-2xl lg:relative lg:inset-auto lg:z-auto lg:h-full lg:rounded-3xl lg:shadow-xs bg-surface-container-lowest text-on-surface overflow-hidden shrink-0 flex flex-col transition duration-300 ease-m3-emphasized ${
                isSidebarOpen === true
                  ? "translate-x-0 visible lg:w-80 xl:w-90 lg:max-w-[calc(100vw-24px)]"
                  : isSidebarOpen === "auto"
                    ? "-translate-x-full max-lg:invisible pointer-events-none lg:pointer-events-auto lg:translate-x-0 lg:visible lg:w-80 xl:w-90 lg:max-w-[calc(100vw-24px)]"
                    : isLeftRailHiddenDesktop
                      ? "-translate-x-full invisible pointer-events-none lg:w-0 lg:opacity-0 lg:-mr-2"
                      : "-translate-x-full max-lg:invisible pointer-events-none lg:pointer-events-auto lg:translate-x-0 lg:w-14"
              }`}
              aria-label="Lộ trình khóa học"
            >
              {/* Collapsed Learning Mini-Rail (Desktop only, hidden in Focus AI Mode) */}
              {isSidebarOpen === false && !isAiFocusExpanded && (
                <CourseSyllabusMiniRail
                  course={course}
                  progress={progress}
                  activeWeekIndex={activeWeekIndex}
                  prevItem={prevItem}
                  nextItem={nextItem}
                  isWeekUnlocked={isWeekUnlocked}
                  onOpenSidebar={() => setIsSidebarOpen(true)}
                  onSelectWeek={(weekId) => {
                    setCollapsedWeeks((prev) => ({ ...prev, [weekId]: false }));
                    setIsSidebarOpen(true);
                  }}
                  onPrevLesson={handlePrevLesson}
                  onNextLesson={handleNextLesson}
                />
              )}

              {/* Expanded Full Drawer Content - Isolated Subcomponent to prevent parent re-renders */}
              <CourseSyllabusDrawer
                course={course}
                isSidebarOpen={isSidebarOpen}
                activeItem={activeItem}
                progress={progress}
                videoPositions={videoPositionsMap}
                collapsedWeeks={collapsedWeeks}
                onClose={() => setIsSidebarOpen(false)}
                onToggleWeek={toggleWeek}
                onSelectItem={(item) => {
                  selectLearningItem(item);
                  setActiveQuiz(null);
                }}
                onSetLockNotice={setLockNotice}
                isItemLocked={isItemLocked}
                isWeekUnlocked={isWeekUnlocked}
                isPaidAccess={isPaidAccess}
                isPreviewMode={isPreviewMode}
                isGradedItem={isGradedItem}
              />
            </aside>
          </>
        )}

        {/* Center Workspace & Bottom Panels */}
        <main className="flex-1 flex flex-col overflow-hidden relative z-0 isolate text-on-surface min-w-0 h-full">
          {/* Lock Notice Banner */}
          {lockNotice && !isQuizActive && (
            <div className="p-3 bg-warning/10 text-warning-text text-xs font-semibold flex items-center justify-between px-4 sm:px-6 z-1 animate-fade-in gap-3 rounded-2xl mb-2">
              <span>{lockNotice}</span>
              <div className="flex items-center gap-2 shrink-0">
                {!isPaidAccess && (
                  <Link
                    href="/billing?tab=orders"
                    className="px-3 py-1 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground font-bold text-xs transition-colors shadow-xs"
                  >
                    Nâng cấp Plus
                  </Link>
                )}
                <Button
                  type="button"
                  variant="text"
                  iconOnly
                  onClick={() => setLockNotice("")}
                  aria-label="Đóng thông báo"
                  className="p-1 size-6 text-warning-text hover:opacity-75"
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}

          {/* Center Video & Side Tool Panel Layout */}
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden relative min-h-0 gap-1.5 sm:gap-2">
            {/* Left/Center Video Media Viewer Canvas - MD3 Floating Surface Card */}
            <div
              className={`min-w-0 bg-surface-container-lowest text-on-surface rounded-3xl shadow-xs overflow-hidden flex flex-col relative min-h-0 ${
                isPanelOpen === true
                  ? isVideoItem
                    ? "shrink-0 lg:flex-1 lg:shrink"
                    : "flex-1 max-h-[38dvh] lg:max-h-none"
                  : "flex-1"
              }`}
            >
              <VideoPlayer
                videoRef={videoRef}
                activeItem={activeItem}
                userId={effectiveUserId}
                initialTime={initialVideoTime}
                initialMaxWatchedTime={initialVideoMaxWatched}
                restrictForwardSeek={restrictForwardSeek}
                onForwardSeekBlocked={handleForwardSeekBlocked}
                pauseOnHidden={pauseVideoOnHidden}
                onPausedByVisibility={handlePausedByVisibility}
                activeQuiz={activeQuiz}
                selectedOption={selectedOption}
                quizSubmitted={quizSubmitted}
                completedItemIds={progress?.completedItemIds || []}
                onTimeUpdate={handleTimeUpdate}
                onSeeking={handleSeeking}
                onSeeked={handleVideoSeeked}
                onPlay={() => setIsVideoPlaying(true)}
                onPause={() => {
                  setIsVideoPlaying(false);
                  const { positionSeconds, durationSeconds } = readPlayerMetrics();
                  const playerMax =
                    (videoRef.current as UniversalVideoRef | null)?.getMaxWatchedTime?.() ?? 0;
                  const effectiveMax = Math.max(maxTimeRef.current, playerMax);
                  maxTimeRef.current = effectiveMax;
                  videoTracker.reportPause(positionSeconds, durationSeconds, effectiveMax);
                }}
                onEnded={() => {
                  setIsVideoPlaying(false);
                  const { durationSeconds } = readPlayerMetrics();
                  const playerMax =
                    (videoRef.current as UniversalVideoRef | null)?.getMaxWatchedTime?.() ?? 0;
                  const effectiveMax = Math.max(maxTimeRef.current, playerMax, durationSeconds);
                  maxTimeRef.current = effectiveMax;
                  videoTracker.reportEnded(durationSeconds, effectiveMax);
                }}
                onSelectOption={setSelectedOption}
                onSubmitQuiz={handleQuizSubmit}
                onContinueVideo={handleContinueVideo}
                onMarkComplete={handleMarkItemComplete}
                isPreviewMode={isPreviewMode}
                isPaidAccess={isPaidAccess}
                onSelectAiPrompt={(promptText) => {
                  if (!isAiSupported) return;
                  setActiveTab("ai_assistant");
                  setIsPanelOpen(true);
                  setExternalAiPrompt(promptText);
                }}
                onNextLesson={handleNextLesson}
                onQuizActiveChange={setIsQuizActive}
                isPanelOpen={isPanelOpen === true}
              />

              {/* Bottom Next Lesson Action Bar (non-overlapping) */}
              {nextItem && !isQuizActive && (
                <div className="shrink-0 border-t border-outline-variant/60 bg-surface-container-lowest px-4 py-2 flex items-center justify-end">
                  <Button
                    type="button"
                    variant="tonal"
                    onClick={handleNextLesson}
                    className="px-4 py-1.5 rounded-full text-xs font-semibold bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container border border-outline-variant/60 hover:border-primary/40 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
                    title={`Chuyển sang: ${nextItem.title}`}
                    aria-label={`Chuyển sang: ${nextItem.title}`}
                  >
                    <span>{"Bài tiếp theo"}</span>
                    <ChevronRight className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </div>

            {/* Right Tool & AI Sidebar Workspace */}
            <LearnSidebarWorkspace
              courseId={resolvedCourseId}
              course={course}
              activeItem={activeItem}
              progress={progress}
              notes={activeItemNotes}
              allCourseNotes={notes}
              isItemLockedById={isItemLockedById}
              highlightText={highlightText}
              noteComment={noteComment}
              savingNote={savingNote}
              noteError={noteError}
              activeTab={activeTab as SidebarTab}
              isPanelOpen={isPanelOpen}
              isVideoItem={isVideoItem}
              isLectureItem={isLectureItem}
              isPreviewMode={isPreviewMode}
              isAiSupported={isAiSupported}
              externalAiPrompt={externalAiPrompt}
              urlThreadId={urlThreadId}
              nextItem={nextItem}
              onTabClick={handleTabClick}
              onCloseAiAssistant={handleCloseAiAssistant}
              onClosePanel={() => {
                if (isAiWorkspaceExpanded) {
                  setSidebarExpandState(false);
                }
                setIsPanelOpen(false);
              }}
              onSeekVideo={handleSeekVideo}
              onNextLesson={handleNextLesson}
              onNoteCreated={(newNote) => setNotes((prev) => [newNote, ...prev])}
              onHighlightTextChange={(text) => {
                setHighlightText(text);
                if (noteError) setNoteError("");
              }}
              onNoteCommentChange={(text) => {
                setNoteComment(text);
                if (noteError) setNoteError("");
              }}
              onSaveNote={handleSaveNote}
              onDeleteNote={handleDeleteNote}
              onResetDeadlines={handleResetDeadlines}
              onExternalPromptConsumed={() => setExternalAiPrompt(null)}
              isExpanded={isAiFocusExpanded}
              onToggleExpand={handleToggleSidebarExpand}
            />
          </div>
        </main>

        <CourseCompletionModal
          isOpen={showCompletionModal}
          onClose={() => setShowCompletionModal(false)}
          courseId={resolvedCourseId}
          courseTitle={course?.title || "Khóa học LMS"}
          certificateId={certificateId || undefined}
        />
      </div>
    </div>
  );
}

export function CoursePlayerClient(props: CoursePlayerClientProps) {
  return (
    <Suspense
      fallback={
        <div
          data-page="learn"
          className="min-h-dvh bg-surface-container-low flex items-center justify-center text-muted-foreground"
        >
          <div className="flex items-center gap-3">
            <div className="size-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span aria-live="polite">Đang mở Trình phát bài học…</span>
          </div>
        </div>
      }
    >
      <CoursePlayerContent {...props} />
    </Suspense>
  );
}
