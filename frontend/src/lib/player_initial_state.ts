import type { Course, LearningItem } from "@/gen/catalog/v1/catalog_pb";
import type { LearningProgress } from "@/gen/learning/v1/learning_pb";

export type PlayerSidebarTab = "transcript" | "forum" | "notes" | "deadlines" | "ai_assistant";
export type ResponsivePanelState = "auto" | boolean;

export function isGradedLearningItem(type: number): boolean {
  return type === 4 || type === 5 || type === 6;
}

export function isCourseWeekUnlocked(
  course: Course | null,
  progress: LearningProgress | null,
  weekIndex: number,
  options: { isPreviewMode: boolean; isPaidAccess: boolean },
): boolean {
  if (options.isPreviewMode || weekIndex === 0 || !course) return true;
  if (!options.isPaidAccess) return false;
  for (let k = 0; k < weekIndex; k++) {
    const precedingWeek = course.weekModules[k];
    if (!precedingWeek) continue;
    const allPrecedingItems = precedingWeek.lessons.flatMap((l) => l.items);
    const allDone = allPrecedingItems.every((item) => progress?.completedItemIds.includes(item.id));
    if (!allDone) return false;
  }
  return true;
}

export function isCourseItemLocked(
  course: Course | null,
  progress: LearningProgress | null,
  item: { type: number },
  weekIndex: number,
  options: { isPreviewMode: boolean; isPaidAccess: boolean },
): boolean {
  if (options.isPreviewMode) return false;
  if (!options.isPaidAccess && isGradedLearningItem(item.type)) return true;
  if (!isCourseWeekUnlocked(course, progress, weekIndex, options)) return true;
  return false;
}

export function findLearningItemById(
  course: Course | null,
  itemId: string | null | undefined,
): { item: LearningItem; weekIndex: number } | null {
  if (!course || !itemId) return null;
  for (let weekIndex = 0; weekIndex < course.weekModules.length; weekIndex++) {
    const wm = course.weekModules[weekIndex];
    for (const lesson of wm.lessons) {
      const found = lesson.items.find((item) => item.id === itemId);
      if (found) {
        return { item: found, weekIndex };
      }
    }
  }
  return null;
}

export function findFirstUnlockedItem(
  course: Course | null,
  progress: LearningProgress | null,
  options: { isPreviewMode: boolean; isPaidAccess: boolean },
): LearningItem | null {
  if (!course) return null;
  for (let weekIndex = 0; weekIndex < course.weekModules.length; weekIndex++) {
    const wm = course.weekModules[weekIndex];
    for (const lesson of wm.lessons) {
      for (const item of lesson.items) {
        if (!isCourseItemLocked(course, progress, item, weekIndex, options)) {
          return item;
        }
      }
    }
  }
  return course.weekModules[0]?.lessons[0]?.items[0] ?? null;
}

export function getLockedItemNotice(
  item: { type: number },
  weekIndex: number,
  options: { isPreviewMode: boolean; isPaidAccess: boolean },
): string {
  if (!options.isPreviewMode && !options.isPaidAccess && isGradedLearningItem(item.type)) {
    return "Tài khoản đang ở chế độ học thử (Miễn phí). Vui lòng nâng cấp quyền truy cập đầy đủ hoặc sử dụng mã doanh nghiệp / Hỗ trợ tài chính để làm bài kiểm tra tính điểm.";
  }
  if (!options.isPaidAccess && weekIndex > 0) {
    return "Tài khoản của bạn đang ở chế độ học thử (Miễn phí). Vui lòng đăng ký LMS AI Plus hoặc mua khóa học để mở khóa từ Tuần 2 trở đi.";
  }
  return `Bạn cần hoàn thành tất cả các bài học ở Tuần ${weekIndex} để mở khóa Tuần ${weekIndex + 1}.`;
}

export function resolveInitialActiveItem(params: {
  course: Course | null;
  progress: LearningProgress | null;
  requestedItemId: string | null;
  isPreviewMode: boolean;
  hasPaidAccess: boolean | null;
}): { item: LearningItem | null; lockNotice: string } {
  const { course, progress, requestedItemId, isPreviewMode, hasPaidAccess } = params;
  if (!course) return { item: null, lockNotice: "" };

  let matched = findLearningItemById(course, requestedItemId);
  if (!matched && !isPreviewMode && progress?.lastAccessedItemId) {
    matched = findLearningItemById(course, progress.lastAccessedItemId);
  }
  if (!matched) {
    const firstItem = course.weekModules[0]?.lessons[0]?.items[0] ?? null;
    matched = firstItem ? { item: firstItem, weekIndex: 0 } : null;
  }

  if (!matched) return { item: null, lockNotice: "" };

  if (!isPreviewMode && hasPaidAccess !== null && progress) {
    const lockOptions = { isPreviewMode: false, isPaidAccess: hasPaidAccess };
    if (isCourseItemLocked(course, progress, matched.item, matched.weekIndex, lockOptions)) {
      const unlocked = findFirstUnlockedItem(course, progress, lockOptions);
      return {
        item: unlocked ?? matched.item,
        lockNotice: getLockedItemNotice(matched.item, matched.weekIndex, lockOptions),
      };
    }
  }

  return { item: matched.item, lockNotice: "" };
}

export function resolveInitialSidebarTab(params: {
  urlTab: string | null | undefined;
  urlThreadId: string | null | undefined;
  activeItem: LearningItem | null;
  isPreviewMode: boolean;
}): PlayerSidebarTab {
  const { urlTab, urlThreadId, activeItem, isPreviewMode } = params;
  const isVideoItem = activeItem?.type === 1 || Boolean(activeItem?.videoUrl);
  const isLectureItem = isVideoItem || activeItem?.type === 2;
  const isAiSupported = Boolean(
    activeItem && !isPreviewMode && ![4, 5, 6].includes(activeItem.type),
  );

  let tab: PlayerSidebarTab;
  if (urlThreadId || urlTab === "forum") {
    tab = "forum";
  } else if (urlTab && ["transcript", "notes", "deadlines", "ai_assistant"].includes(urlTab)) {
    tab = urlTab as PlayerSidebarTab;
  } else {
    tab = "transcript";
  }

  if (tab === "ai_assistant" && activeItem && !isAiSupported) {
    tab = "transcript";
  }
  if (activeItem) {
    if (tab === "transcript" && !isVideoItem) {
      tab = isLectureItem ? "notes" : "deadlines";
    } else if (tab === "notes" && !isLectureItem) {
      tab = "deadlines";
    }
  }

  return tab;
}
