"use client";

import { useEffect, useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getRpcClient } from "@/lib/connect_client";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { invalidateCourseCatalogCaches } from "@/lib/query_hooks";
import { create } from "@bufbuild/protobuf";
import {
  CatalogService,
  CourseStatus,
  EssayGradingMode,
  ItemType,
  SubtitleTrackSchema,
  type Course,
  type LearningItem,
} from "@/gen/catalog/v1/catalog_pb";
import type { SubtitleTrackItem } from "@/lib/subtitle_languages";
import { AssessmentService, type QuestionBank } from "@/gen/assessment/v1/assessment_pb";
import { useToast } from "@/components/ui/Toast";
import type { InVideoQuizItem } from "@/components/course/InVideoQuizEditor";

export interface LearningItemPayload {
  lessonId: string;
  title: string;
  type: ItemType;
  estimatedMinutes: number;
  videoUrl?: string;
  subtitleTracks?: SubtitleTrackItem[];
  inVideoQuizzes?: InVideoQuizItem[];
  readingMarkdown?: string;
  starterCode?: string;
  testCasesJson?: string;
  language?: string;
  rubricCriteriaJson?: string;
  essayGradingMode?: EssayGradingMode;
  requiredPeerReviews?: number;
  coldStartHours?: number;
  essayMaxAttempts?: number | string;
  quizBankId?: string;
  quizMatrixId?: string;
  quizTimeLimit?: number | string;
  quizPassingThreshold?: number | string;
  quizEasyCount?: number | string;
  quizMediumCount?: number | string;
  quizHardCount?: number | string;
  quizMaxAttempts?: number | string;
  quizCooldownHours?: number | string;
}

export interface UpdateItemPayload extends Omit<LearningItemPayload, "lessonId"> {
  id: string;
  lessonId?: string;
  quizMatrixId?: string;
}

export function useCourseBuilder(courseId: string) {
  const [course, setCourse] = useState<Course | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submittingLaunch, setSubmittingLaunch] = useState(false);
  const [questionBanks, setQuestionBanks] = useState<QuestionBank[]>([]);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    type: "week" | "lesson" | "item";
    id: string;
    title: string;
  } | null>(null);
  const toast = useToast();
  const queryClient = useQueryClient();

  const fetchCourseDetail = useCallback(async () => {
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.getCourseDetail({ idOrSlug: courseId });
      if (res.course) {
        setCourse(res.course);
      }

      const assessmentClient = getRpcClient(AssessmentService);
      const banksRes = await assessmentClient.listQuestionBanks({ courseId });
      setQuestionBanks(banksRes.banks || []);
    } catch (err: unknown) {
      console.error("Failed to load course details:", err);
      toast.error(mapConnectError(err, "Khóa học không tồn tại."));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  const refreshAfterMutation = useCallback(async () => {
    await invalidateCourseCatalogCaches(queryClient, courseId);
    await fetchCourseDetail();
  }, [queryClient, courseId, fetchCourseDetail]);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const client = getRpcClient(CatalogService);
        const res = await client.getCourseDetail({ idOrSlug: courseId });
        if (!ignore && res.course) {
          setCourse(res.course);
        }

        const assessmentClient = getRpcClient(AssessmentService);
        const banksRes = await assessmentClient.listQuestionBanks({ courseId });
        if (!ignore) {
          setQuestionBanks(banksRes.banks || []);
        }
      } catch (err: unknown) {
        if (!ignore) {
          console.error("Failed to load course details:", err);
          toast.error(mapConnectError(err, "Khóa học không tồn tại."));
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  const handleSubmitForLaunch = async () => {
    if (!course) return;
    setSubmittingLaunch(true);
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.submitCourseForLaunch({ courseId: course.id });
      if (res.course) {
        setCourse(res.course);
      }
      await invalidateCourseCatalogCaches(queryClient, course.id);
      toast.success(
        "Đã gửi yêu cầu phê duyệt khóa học thành công! Trạng thái hiện tại: PENDING_REVIEW.",
      );
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Không thể gửi yêu cầu phê duyệt."));
    } finally {
      setSubmittingLaunch(false);
    }
  };

  const handleCreateWeek = async (title: string, summary: string) => {
    if (!title.trim()) return false;
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      await client.createWeekModule({
        courseId,
        title,
        summary,
      });
      toast.success("Đã thêm Tuần học mới vào khóa học thành công!");
      await refreshAfterMutation();
      return true;
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Thêm Tuần học thất bại."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateWeek = async (id: string, title: string, summary: string) => {
    if (!title.trim()) return false;
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      await client.updateWeekModule({
        id,
        courseId,
        title,
        summary,
      });
      toast.success("Đã cập nhật thông tin Tuần học thành công!");
      await refreshAfterMutation();
      return true;
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Cập nhật Tuần học thất bại."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWeek = (weekId: string, weekTitle: string) => {
    if (course?.status === CourseStatus.PUBLISHED) {
      toast.error(
        `Không thể xóa Tuần học "${weekTitle}" vì khóa học đã được xuất bản (PUBLISHED).`,
      );
      return;
    }
    setConfirmDeleteTarget({ type: "week", id: weekId, title: weekTitle });
  };

  const handleCreateLesson = async (
    weekModuleId: string,
    title: string,
    estimatedMinutes: number,
  ) => {
    if (!weekModuleId || !title.trim()) return false;
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      await client.createLesson({
        courseId,
        weekModuleId,
        title,
        estimatedMinutes,
      });
      toast.success(`Đã thêm Bài học "${title}" thành công!`);
      await refreshAfterMutation();
      return true;
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Thêm Bài học thất bại."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateLesson = async (id: string, title: string, estimatedMinutes: number) => {
    if (!title.trim()) return false;
    setSaving(true);
    try {
      const client = getRpcClient(CatalogService);
      await client.updateLesson({
        id,
        courseId,
        title,
        estimatedMinutes,
      });
      toast.success("Đã cập nhật Bài học thành công!");
      await refreshAfterMutation();
      return true;
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Cập nhật Bài học thất bại."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLesson = (lessonId: string, lessonTitle: string) => {
    if (course?.status === CourseStatus.PUBLISHED) {
      toast.error(
        `Không thể xóa Bài học "${lessonTitle}" vì khóa học đã được xuất bản (PUBLISHED).`,
      );
      return;
    }
    setConfirmDeleteTarget({ type: "lesson", id: lessonId, title: lessonTitle });
  };

  /** Creates one item (and its quiz matrix) without touching UI state. Throws on failure. */
  const createItem = async (payload: LearningItemPayload) => {
    const client = getRpcClient(CatalogService);
    const res = await client.createLearningItem({
      courseId: course?.id || courseId,
      lessonId: payload.lessonId,
      title: payload.title,
      type: payload.type,
      estimatedMinutes: payload.estimatedMinutes,
      videoUrl: payload.type === ItemType.VIDEO ? payload.videoUrl : "",
      subtitleTracks:
        payload.type === ItemType.VIDEO
          ? (payload.subtitleTracks ?? []).map((t) =>
              create(SubtitleTrackSchema, {
                id: t.id,
                language: t.language,
                label: t.label,
                vttUrl: t.vttUrl,
                source: t.source,
                verificationStatus: t.verificationStatus,
                isDefault: t.isDefault,
                isVisible: t.isVisible,
                cueCount: t.cueCount,
                contentVersion: t.contentVersion,
                sourceVersion: t.sourceVersion,
                verifiedBy: t.verifiedBy,
                verifiedAt: t.verifiedAt,
              }),
            )
          : [],
      inVideoQuizzes:
        payload.type === ItemType.VIDEO
          ? payload.inVideoQuizzes?.map((q) => ({
              timestampSeconds: q.timestampSeconds,
              question: q.question,
              options: q.options,
              correctOptionIndex: q.correctOptionIndex,
              explanation: q.explanation,
            }))
          : [],
      readingMarkdown:
        payload.type === ItemType.READING ||
        payload.type === ItemType.AUTO_GRADED_LAB ||
        payload.type === ItemType.PEER_REVIEW
          ? payload.readingMarkdown || ""
          : "",
      starterCode: payload.type === ItemType.AUTO_GRADED_LAB ? payload.starterCode : "",
      testCasesJson: payload.type === ItemType.AUTO_GRADED_LAB ? payload.testCasesJson : "",
      language: payload.type === ItemType.AUTO_GRADED_LAB ? payload.language : "",
      rubricCriteriaJson: payload.type === ItemType.PEER_REVIEW ? payload.rubricCriteriaJson : "",
      essayGradingMode:
        payload.type === ItemType.PEER_REVIEW
          ? payload.essayGradingMode || EssayGradingMode.PEER_REVIEW
          : EssayGradingMode.UNSPECIFIED,
      requiredPeerReviews:
        payload.type === ItemType.PEER_REVIEW ? (payload.requiredPeerReviews ?? 3) : 3,
      coldStartHours: payload.type === ItemType.PEER_REVIEW ? (payload.coldStartHours ?? 48) : 48,
      essayMaxAttempts:
        payload.type === ItemType.PEER_REVIEW
          ? payload.essayMaxAttempts != null
            ? Math.max(1, Number(payload.essayMaxAttempts))
            : 3
          : 3,
      quizMatrixId:
        payload.type === ItemType.PRACTICE_QUIZ || payload.type === ItemType.GRADED_QUIZ
          ? payload.quizBankId
          : "",
    });

    const createdItem = res.item;
    if (
      (payload.type === ItemType.PRACTICE_QUIZ || payload.type === ItemType.GRADED_QUIZ) &&
      payload.quizBankId &&
      createdItem
    ) {
      const parsedCooldown = parseInt(String(payload.quizCooldownHours), 10);
      const assessmentClient = getRpcClient(AssessmentService);
      await assessmentClient.configureQuizMatrix({
        itemId: createdItem.id,
        bankId: payload.quizBankId,
        timeLimitMinutes: parseInt(String(payload.quizTimeLimit), 10) || 15,
        passingThresholdPercent: parseFloat(String(payload.quizPassingThreshold)) || 80,
        easyCount: parseInt(String(payload.quizEasyCount), 10) || 0,
        mediumCount: parseInt(String(payload.quizMediumCount), 10) || 0,
        hardCount: parseInt(String(payload.quizHardCount), 10) || 0,
        shuffleOptions: true,
        maxAttempts: parseInt(String(payload.quizMaxAttempts), 10) || 3,
        cooldownHours: Number.isFinite(parsedCooldown) && parsedCooldown >= 0 ? parsedCooldown : 8,
      });
    }
  };

  const handleCreateItem = async (payload: LearningItemPayload) => {
    if (!payload.lessonId || !payload.title.trim()) return false;
    setSaving(true);
    try {
      await createItem(payload);
      toast.success(`Đã thêm Học liệu "${payload.title}" vào bài học thành công!`);
      await refreshAfterMutation();
      return true;
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Thêm Học liệu thất bại."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  /**
   * Updates one item without touching UI state. Throws on failure.
   * Returns true when the change was queued for admin review instead of applied.
   */
  const updateItem = async (payload: UpdateItemPayload): Promise<boolean> => {
    const client = getRpcClient(CatalogService);
    const updateRes = await client.updateLearningItem({
      id: payload.id,
      courseId,
      lessonId: payload.lessonId || "",
      title: payload.title,
      type: payload.type,
      estimatedMinutes: payload.estimatedMinutes,
      videoUrl: payload.type === ItemType.VIDEO ? payload.videoUrl : undefined,
      subtitleTracks:
        payload.type === ItemType.VIDEO
          ? (payload.subtitleTracks ?? []).map((t) =>
              create(SubtitleTrackSchema, {
                id: t.id,
                language: t.language,
                label: t.label,
                vttUrl: t.vttUrl,
                source: t.source,
                verificationStatus: t.verificationStatus,
                isDefault: t.isDefault,
                isVisible: t.isVisible,
                cueCount: t.cueCount,
                contentVersion: t.contentVersion,
                sourceVersion: t.sourceVersion,
                verifiedBy: t.verifiedBy,
                verifiedAt: t.verifiedAt,
              }),
            )
          : [],
      readingMarkdown:
        payload.type === ItemType.READING ||
        payload.type === ItemType.AUTO_GRADED_LAB ||
        payload.type === ItemType.PEER_REVIEW
          ? payload.readingMarkdown
          : undefined,
      inVideoQuizzes:
        payload.type === ItemType.VIDEO
          ? payload.inVideoQuizzes?.map((q) => ({
              timestampSeconds: q.timestampSeconds,
              question: q.question,
              options: q.options,
              correctOptionIndex: q.correctOptionIndex,
              explanation: q.explanation,
            }))
          : undefined,
      starterCode: payload.type === ItemType.AUTO_GRADED_LAB ? payload.starterCode : undefined,
      testCasesJson: payload.type === ItemType.AUTO_GRADED_LAB ? payload.testCasesJson : undefined,
      language: payload.type === ItemType.AUTO_GRADED_LAB ? payload.language : undefined,
      rubricCriteriaJson:
        payload.type === ItemType.PEER_REVIEW ? payload.rubricCriteriaJson : undefined,
      essayGradingMode:
        payload.type === ItemType.PEER_REVIEW
          ? payload.essayGradingMode || EssayGradingMode.PEER_REVIEW
          : EssayGradingMode.UNSPECIFIED,
      requiredPeerReviews:
        payload.type === ItemType.PEER_REVIEW ? (payload.requiredPeerReviews ?? 3) : undefined,
      coldStartHours:
        payload.type === ItemType.PEER_REVIEW ? (payload.coldStartHours ?? 48) : undefined,
      essayMaxAttempts:
        payload.type === ItemType.PEER_REVIEW
          ? payload.essayMaxAttempts != null
            ? Math.max(1, Number(payload.essayMaxAttempts))
            : 3
          : undefined,
      quizMatrixId:
        payload.type === ItemType.PRACTICE_QUIZ || payload.type === ItemType.GRADED_QUIZ
          ? payload.quizMatrixId || payload.quizBankId
          : undefined,
    });

    if (updateRes.isPendingReview) return true;

    const bankIdToUse = payload.quizBankId || payload.quizMatrixId;
    if (
      (payload.type === ItemType.PRACTICE_QUIZ || payload.type === ItemType.GRADED_QUIZ) &&
      bankIdToUse
    ) {
      const parsedCooldown = parseInt(String(payload.quizCooldownHours), 10);
      const assessmentClient = getRpcClient(AssessmentService);
      await assessmentClient.configureQuizMatrix({
        itemId: payload.id,
        bankId: bankIdToUse,
        timeLimitMinutes: parseInt(String(payload.quizTimeLimit), 10) || 15,
        passingThresholdPercent: parseFloat(String(payload.quizPassingThreshold)) || 80,
        easyCount: parseInt(String(payload.quizEasyCount), 10) || 0,
        mediumCount: parseInt(String(payload.quizMediumCount), 10) || 0,
        hardCount: parseInt(String(payload.quizHardCount), 10) || 0,
        shuffleOptions: true,
        maxAttempts: parseInt(String(payload.quizMaxAttempts), 10) || 3,
        cooldownHours: Number.isFinite(parsedCooldown) && parsedCooldown >= 0 ? parsedCooldown : 8,
      });
    }
    return false;
  };

  const handleUpdateItem = async (payload: UpdateItemPayload) => {
    if (!payload.id || !payload.title.trim()) return false;
    setSaving(true);
    try {
      const isPendingReview = await updateItem(payload);
      if (isPendingReview) {
        toast.success(
          "Đã gửi đề xuất cập nhật học liệu! Nội dung mới sẽ được áp dụng sau khi Quản trị viên phê duyệt.",
        );
        await fetchCourseDetail();
        return true;
      }

      toast.success("Đã cập nhật nội dung Học liệu thành công!");
      await refreshAfterMutation();
      return true;
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Cập nhật Học liệu thất bại."));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteItem = (itemId: string, itemTitle: string) => {
    if (course?.status === CourseStatus.PUBLISHED) {
      toast.error(
        `Không thể xóa Học liệu "${itemTitle}" vì khóa học đã được xuất bản (PUBLISHED).`,
      );
      return;
    }
    setConfirmDeleteTarget({ type: "item", id: itemId, title: itemTitle });
  };

  const executeConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    const { type, id, title } = confirmDeleteTarget;
    try {
      const client = getRpcClient(CatalogService);
      if (type === "week") {
        await client.deleteWeekModule({ id, courseId });
        if (course?.weekModules) {
          const remainingWeeks = course.weekModules
            .filter((w) => w.id !== id)
            .map((w, idx) => ({ ...w, weekNumber: idx + 1 }));
          setCourse({ ...course, weekModules: remainingWeeks });
        }
        toast.success(`Đã xóa Tuần học "${title}" thành công!`);
      } else if (type === "lesson") {
        await client.deleteLesson({ id, courseId });
        toast.success(`Đã xóa Bài học "${title}" thành công!`);
      } else if (type === "item") {
        await client.deleteLearningItem({ id, courseId });
        toast.success(`Đã xóa Học liệu "${title}" thành công!`);
      }
      try {
        await refreshAfterMutation();
      } catch (refreshErr: unknown) {
        console.warn("Failed to refresh course after delete:", refreshErr);
      }
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Xóa thất bại."));
    } finally {
      setConfirmDeleteTarget(null);
    }
  };

  // Reorder Functions
  const handleReorderWeeks = async (fromIndex: number, toIndex: number) => {
    if (!course || !course.weekModules || fromIndex === toIndex) return;
    const weeks = [...course.weekModules];
    if (fromIndex < 0 || fromIndex >= weeks.length || toIndex < 0 || toIndex >= weeks.length)
      return;

    const [moved] = weeks.splice(fromIndex, 1);
    weeks.splice(toIndex, 0, moved);
    const updatedWeeks = weeks.map((w, idx) => ({ ...w, weekNumber: idx + 1 }));
    setCourse({ ...course, weekModules: updatedWeeks });

    try {
      const client = getRpcClient(CatalogService);
      await client.reorderWeekModules({
        courseId,
        orderedWeekModuleIds: weeks.map((w) => w.id),
      });
      await invalidateCourseCatalogCaches(queryClient, courseId);
      toast.success("Đã cập nhật vị trí Tuần học thành công!");
    } catch (err: unknown) {
      console.error("Failed to save week order:", err);
      await fetchCourseDetail();
    }
  };

  const handleReorderLessons = async (weekId: string, fromIndex: number, toIndex: number) => {
    if (!course || !course.weekModules || fromIndex === toIndex) return;
    const week = course.weekModules.find((w) => w.id === weekId);
    if (!week || !week.lessons) return;

    const lessons = [...week.lessons];
    if (fromIndex < 0 || fromIndex >= lessons.length || toIndex < 0 || toIndex >= lessons.length)
      return;

    const [moved] = lessons.splice(fromIndex, 1);
    lessons.splice(toIndex, 0, moved);

    const updatedWeeks = course.weekModules.map((w) => (w.id === weekId ? { ...w, lessons } : w));
    setCourse({ ...course, weekModules: updatedWeeks });

    try {
      const client = getRpcClient(CatalogService);
      await client.reorderLessons({
        courseId,
        weekModuleId: weekId,
        orderedLessonIds: lessons.map((l) => l.id),
      });
      await invalidateCourseCatalogCaches(queryClient, courseId);
      toast.success("Đã cập nhật thứ tự Bài học thành công!");
    } catch (err: unknown) {
      console.error("Failed to save lesson order:", err);
      await fetchCourseDetail();
    }
  };

  const handleReorderItems = async (lessonId: string, fromIndex: number, toIndex: number) => {
    if (!course || !course.weekModules || fromIndex === toIndex) return;

    let targetWeekId = "";
    let targetItems: LearningItem[] = [];

    for (const w of course.weekModules) {
      const lesson = w.lessons?.find((l) => l.id === lessonId);
      if (lesson && lesson.items) {
        targetWeekId = w.id;
        targetItems = [...lesson.items];
        break;
      }
    }

    if (
      fromIndex < 0 ||
      fromIndex >= targetItems.length ||
      toIndex < 0 ||
      toIndex >= targetItems.length
    )
      return;

    const [moved] = targetItems.splice(fromIndex, 1);
    targetItems.splice(toIndex, 0, moved);

    const updatedWeeks = course.weekModules.map((w) => {
      if (w.id !== targetWeekId) return w;
      return {
        ...w,
        lessons: w.lessons?.map((l) => (l.id === lessonId ? { ...l, items: targetItems } : l)),
      };
    });
    setCourse({ ...course, weekModules: updatedWeeks });

    try {
      const client = getRpcClient(CatalogService);
      await client.reorderLearningItems({
        courseId,
        lessonId,
        orderedItemIds: targetItems.map((i) => i.id),
      });
      await invalidateCourseCatalogCaches(queryClient, courseId);
      toast.success("Đã cập nhật thứ tự Học liệu thành công!");
    } catch (err: unknown) {
      console.error("Failed to save item order:", err);
      await fetchCourseDetail();
    }
  };

  return {
    course,
    setCourse,
    loading,
    saving,
    setSaving,
    submittingLaunch,
    questionBanks,
    fetchCourseDetail,
    refreshAfterMutation,
    handleSubmitForLaunch,
    handleCreateWeek,
    handleUpdateWeek,
    handleDeleteWeek,
    handleCreateLesson,
    handleUpdateLesson,
    handleDeleteLesson,
    createItem,
    updateItem,
    handleCreateItem,
    handleUpdateItem,
    handleDeleteItem,
    confirmDeleteTarget,
    setConfirmDeleteTarget,
    executeConfirmDelete,
    handleReorderWeeks,
    handleReorderLessons,
    handleReorderItems,
  };
}
