"use client";

import { useMemo } from "react";
import {
  useAllInstructorAnalyticsQueries,
  useAllCourseReviewsQueries,
  useAllGradingQueueQueries,
  useForumThreadsQuery,
} from "@/lib/query_hooks";
import { GradingQueueStatus, type GradingQueueItem } from "@/gen/assessment/v1/assessment_pb";
import { getAvatarDataUri } from "@/lib/avatar";
import type { Course, InstructorAnalytics } from "@/gen/catalog/v1/catalog_pb";
import type { StudentPacingRecord } from "../../InstructorPacingModal";
import { formatLastActiveLabel, isInactiveOver7Days } from "../../student-dossier/dossier_helpers";
import type {
  OverviewActionTask,
  OverviewReview,
  OverviewCertificate,
  EnrichedCourseComparisonItem,
} from "../types";

export interface UseInstructorOverviewDataProps {
  courses: Course[];
  enabled: boolean;
  currentTimeMs: number;
}

export function useInstructorOverviewData({
  courses,
  enabled,
  currentTimeMs,
}: UseInstructorOverviewDataProps) {
  // Analytics của tất cả các môn giảng dạy
  const allAnalyticsQueries = useAllInstructorAnalyticsQueries(courses, {
    enabled,
  });

  const analyticsByCourseId = useMemo(() => {
    const map = new Map<string, InstructorAnalytics | null | undefined>();
    courses.forEach((c, idx) => {
      map.set(c.id, allAnalyticsQueries[idx]?.data);
    });
    return map;
  }, [courses, allAnalyticsQueries]);

  // Map số lượng học viên theo từng môn học
  const courseStudentCounts = useMemo<Record<string, number>>(() => {
    const record: Record<string, number> = {};
    courses.forEach((c, idx) => {
      const an = allAnalyticsQueries[idx]?.data;
      const count = an?.totalEnrolledStudents ?? an?.students?.length ?? 0;
      record[c.id] = count;
    });
    return record;
  }, [courses, allAnalyticsQueries]);

  // Tính tổng số lượng sinh viên trên toàn bộ các môn học phụ trách
  const totalStudentsAllCourses = useMemo(() => {
    let count = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      count += an?.totalEnrolledStudents ?? an?.students?.length ?? 0;
    });
    return count;
  }, [courses, analyticsByCourseId]);

  // Danh sách chứng chỉ sinh viên đã hoàn thành trên tất cả các khóa học
  const allCompletedStudentsList = useMemo<OverviewCertificate[]>(() => {
    const list: OverviewCertificate[] = [];
    const seen = new Set<string>();
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      const students = an?.students || [];
      students
        .filter((st) => st.progressPercent >= 100)
        .forEach((st, idx) => {
          const uniqueKey = `${c.id}-${st.userId}`;
          if (seen.has(uniqueKey)) return;
          seen.add(uniqueKey);

          const coursePrefix = c.id
            .replace(/^course-/, "")
            .slice(0, 8)
            .toUpperCase();
          const userSuffix = st.userId.replace(/^user_/, "").toUpperCase();
          list.push({
            certId: `CERT-${coursePrefix}-${userSuffix || idx}`,
            userName: st.userName || "Học viên",
            userEmail: st.userEmail || "",
            courseTitle: c.title,
            issueDate: st.enrolledAt
              ? new Date(st.enrolledAt).toLocaleDateString("vi-VN")
              : "Gần đây",
          });
        });
    });
    return list;
  }, [courses, analyticsByCourseId]);

  const totalCertificatesAllCourses = allCompletedStudentsList.length;

  // Dữ liệu enriched phục vụ Sơ đồ so sánh tỷ lệ hoàn thành theo môn
  const enrichedCoursesForComparison = useMemo<EnrichedCourseComparisonItem[]>(() => {
    return courses.map((course) => {
      const an = analyticsByCourseId.get(course.id);
      const totalStudents = an?.totalEnrolledStudents ?? an?.students?.length ?? 0;
      const completedCount = an?.students?.filter((s) => s.progressPercent >= 100).length ?? 0;
      const inProgressCount = Math.max(0, totalStudents - completedCount);
      const compRate =
        an?.averageCompletionRate != null
          ? Math.round(an.averageCompletionRate)
          : totalStudents > 0
            ? Math.round((completedCount / totalStudents) * 100)
            : 0;
      const rating = an?.averageRating || course.averageRating || 0;
      const reviewCount = an?.reviewCount || course.reviewCount || 0;
      const weekCount = course.weekModules?.length || 0;
      const itemCount = course.weekModules
        ? course.weekModules.reduce(
            (acc, wm) =>
              acc + (wm.lessons?.reduce((lAcc, l) => lAcc + (l.items?.length || 0), 0) || 0),
            0,
          )
        : 0;

      return {
        ...course,
        totalStudents,
        compRate,
        completedCount,
        inProgressCount,
        rating,
        reviewCount,
        pendingAssignments: 0,
        pendingQuestions: 0,
        weekCount,
        itemCount,
      };
    });
  }, [courses, analyticsByCourseId]);

  // Truy vấn đánh giá học viên của toàn bộ các khóa học
  const allReviewsQueries = useAllCourseReviewsQueries(courses, {
    enabled,
  });

  const overviewReviews = useMemo<OverviewReview[]>(() => {
    const list: OverviewReview[] = [];
    courses.forEach((c, idx) => {
      const revs = allReviewsQueries[idx]?.data || [];
      revs.forEach((r) => {
        list.push({
          id: r.id,
          userName: r.userName || "Học viên",
          rating: r.ratingStars || 5,
          courseTitle: c.title,
          courseId: c.id,
          comment: r.commentText || "Khóa học rất hay và bổ ích!",
          timeAgo: r.createdAt ? new Date(r.createdAt).toLocaleDateString("vi-VN") : "Gần đây",
          avatarUrl: getAvatarDataUri(r.userName || r.id || "learner"),
        });
      });
    });
    return list;
  }, [courses, allReviewsQueries]);

  // Tính điểm đánh giá trung bình động trực tiếp từ mảng reviews thực tế
  const avgRatingAllCourses = useMemo(() => {
    if (overviewReviews.length > 0) {
      const sum = overviewReviews.reduce((acc, r) => acc + r.rating, 0);
      return (sum / overviewReviews.length).toFixed(1);
    }
    const ratings = courses.map((c) => c.averageRating).filter((r) => r > 0);
    if (ratings.length === 0) return "0.0";
    return (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1);
  }, [overviewReviews, courses]);

  const totalReviewsAllCourses = useMemo(() => {
    let count = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      count += an?.reviewCount || 0;
    });
    return count;
  }, [courses, analyticsByCourseId]);

  const avgCompletionRateAllCourses = useMemo(() => {
    if (courses.length === 0) return 0;
    let totalRate = 0;
    let count = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      if (an?.averageCompletionRate != null) {
        totalRate += an.averageCompletionRate;
        count++;
      }
    });
    return count > 0 ? Math.round(totalRate / count) : 0;
  }, [courses, analyticsByCourseId]);

  const totalLearningHoursAllCourses = useMemo(() => {
    let hours = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      if (an?.totalLearningHours && an.totalLearningHours > 0) {
        hours += an.totalLearningHours;
      } else if (an?.students) {
        const sec = an.students.reduce((acc, s) => acc + (s.totalTimeSpentSeconds || 0), 0);
        hours += sec / 3600;
      }
    });
    return Math.round(hours * 10) / 10;
  }, [courses, analyticsByCourseId]);

  const paidLearningHoursAllCourses = useMemo(() => {
    let hours = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      if (an?.paidLearningHours && an.paidLearningHours > 0) {
        hours += an.paidLearningHours;
      } else if (an?.students) {
        const sec = an.students
          .filter((s) => s.enrollmentType !== "AUDIT")
          .reduce((acc, s) => acc + (s.totalTimeSpentSeconds || 0), 0);
        hours += sec / 3600;
      }
    });
    return Math.round(hours * 10) / 10;
  }, [courses, analyticsByCourseId]);

  const auditLearningHoursAllCourses = useMemo(() => {
    let hours = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      if (an?.auditLearningHours && an.auditLearningHours > 0) {
        hours += an.auditLearningHours;
      } else if (an?.students) {
        const sec = an.students
          .filter((s) => s.enrollmentType === "AUDIT")
          .reduce((acc, s) => acc + (s.totalTimeSpentSeconds || 0), 0);
        hours += sec / 3600;
      }
    });
    return Math.round(hours * 10) / 10;
  }, [courses, analyticsByCourseId]);

  const paidStudentsAllCourses = useMemo(() => {
    let count = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      if (an?.paidStudentsCount && an.paidStudentsCount > 0) {
        count += an.paidStudentsCount;
      } else if (an?.students) {
        count += an.students.filter((s) => s.enrollmentType !== "AUDIT").length;
      }
    });
    return count;
  }, [courses, analyticsByCourseId]);

  const auditStudentsAllCourses = useMemo(() => {
    let count = 0;
    courses.forEach((c) => {
      const an = analyticsByCourseId.get(c.id);
      if (an?.auditStudentsCount && an.auditStudentsCount > 0) {
        count += an.auditStudentsCount;
      } else if (an?.students) {
        count += an.students.filter((s) => s.enrollmentType === "AUDIT").length;
      }
    });
    return count;
  }, [courses, analyticsByCourseId]);

  const growthPercent = useMemo(() => {
    return 0;
  }, []);

  // Truy vấn hàng đợi bài chấm thi trên toàn bộ các môn học phụ trách (Multi-Course Grading Queue)
  const allGradingQueries = useAllGradingQueueQueries(courses, { enabled });

  const allGradingItems = useMemo(() => {
    const items: GradingQueueItem[] = [];
    allGradingQueries.forEach((q) => {
      if (q.data?.items) {
        items.push(...q.data.items);
      }
    });
    return items;
  }, [allGradingQueries]);

  // Truy vấn chủ đề thảo luận trên toàn bộ các môn học phụ trách
  const { data: allThreads = [] } = useForumThreadsQuery("ALL", undefined, {
    enabled,
  });

  const { overviewActionTasks, totalOverdueTasksCount, overdueGradingByCourseId } = useMemo(() => {
    const instructorCourseIds = new Set(courses.map((c) => c.id));
    const nowMs = currentTimeMs;

    const overdueByCourse = new Map<string, number>();

    type ScoredTask = OverviewActionTask & { score: number };
    const allScoredTasks: ScoredTask[] = [];

    // 1. Bàn chấm bài tập tự luận (Grading Queue Items)
    const pendingGrading = allGradingItems.filter(
      (i) =>
        i.status !== GradingQueueStatus.GRADED &&
        (courses.length === 0 || instructorCourseIds.has(i.courseId)),
    );

    pendingGrading.forEach((item) => {
      const submittedMs = item.submittedAt ? new Date(item.submittedAt).getTime() : 0;
      const hoursElapsed = submittedMs > 0 ? Math.floor((nowMs - submittedMs) / (3600 * 1000)) : 0;
      const isPast48h = hoursElapsed >= 48;

      if (isPast48h && item.courseId) {
        overdueByCourse.set(item.courseId, (overdueByCourse.get(item.courseId) || 0) + 1);
      }

      let urgencyLevel: "critical" | "warning" | "normal" = "normal";
      let urgencyLabel = "Chờ chấm";
      let score = 50;

      if (item.isAppeal) {
        urgencyLevel = "critical";
        urgencyLabel = "Khiếu nại";
        score = 1000;
      } else if (isPast48h) {
        urgencyLevel = "critical";
        urgencyLabel = `Quá hạn ${hoursElapsed}h`;
        score = 800 + Math.min(hoursElapsed, 100);
      } else if (item.isOutlier) {
        urgencyLevel = "warning";
        urgencyLabel = "Lệch điểm";
        score = 600;
      } else if (hoursElapsed >= 24) {
        urgencyLevel = "warning";
        urgencyLabel = `Sắp trễ (${hoursElapsed}h)`;
        score = 400 + hoursElapsed;
      } else if (hoursElapsed > 0) {
        urgencyLevel = "normal";
        urgencyLabel = `Mới nộp (${hoursElapsed}h)`;
        score = 100 + hoursElapsed;
      }

      const targetCourseId = item.courseId || courses[0]?.id || "";
      allScoredTasks.push({
        id: `task-grading-${item.submissionId}`,
        type: "grading",
        title: item.itemTitle || "Bài nộp đánh giá ngang hàng",
        studentName: item.studentName || "Sinh viên",
        courseTitle: item.courseTitle || "Khóa học",
        timeAgo: urgencyLabel,
        actionText: "Chấm ngay",
        actionUrl: targetCourseId
          ? `/instructor/courses/${targetCourseId}/grading`
          : "/instructor/courses",
        urgencyLevel,
        urgencyLabel,
        isAppeal: item.isAppeal,
        isOverdue: isPast48h,
        score,
      });
    });

    // 2. Diễn đàn thảo luận & Q&A (Forum Threads)
    const pendingQA = allThreads.filter((th) => {
      if (courses.length > 0 && !instructorCourseIds.has(th.courseId)) return false;
      const r = (th.authorRole || "").toUpperCase();
      const isStaff =
        r.includes("INSTRUCTOR") ||
        r.includes("GIẢNG VIÊN") ||
        r === "2" ||
        r.includes("TA") ||
        r === "3" ||
        r.includes("ADMIN");
      const titleLower = th.title.trim().toLowerCase();
      const isAnnouncement =
        titleLower.startsWith("[thông báo]") ||
        titleLower.startsWith("[thong bao]") ||
        titleLower.startsWith("[announcement]");
      const hasStaffReply = th.replies?.some((reply) => reply.isStaffAnswer);
      return !th.isStaffPinned && !isStaff && !isAnnouncement && !hasStaffReply;
    });

    pendingQA.forEach((thread) => {
      const course = courses.find((c) => c.id === thread.courseId);
      const createdMs = thread.createdAt ? new Date(thread.createdAt).getTime() : 0;
      const hoursElapsed = createdMs > 0 ? Math.floor((nowMs - createdMs) / (3600 * 1000)) : 0;

      let urgencyLevel: "critical" | "warning" | "normal" = "normal";
      let urgencyLabel = "Cần phản hồi";
      let score = 50;
      let isOverdue = false;

      if (hoursElapsed >= 24) {
        urgencyLevel = "critical";
        urgencyLabel = `Chờ >24h`;
        isOverdue = true;
        score = 750 + Math.min(hoursElapsed, 100);
      } else if (hoursElapsed >= 12 || thread.upvoteCount >= 2) {
        urgencyLevel = "warning";
        urgencyLabel = `Chờ ${hoursElapsed}h`;
        score = 350 + hoursElapsed;
      } else if (hoursElapsed > 0) {
        urgencyLevel = "normal";
        urgencyLabel = `Mới hỏi (${hoursElapsed}h)`;
        score = 100 + hoursElapsed;
      }

      const targetCourseId = thread.courseId || courses[0]?.id || "";
      allScoredTasks.push({
        id: `task-qa-${thread.id}`,
        type: "video_qa",
        title: thread.title,
        lessonTitle: "Hỏi đáp thảo luận",
        studentName: thread.authorName || "Sinh viên",
        courseTitle: course?.title || "Khóa học",
        timeAgo: urgencyLabel,
        actionText: "Trả lời",
        actionUrl: targetCourseId ? `/forum?courseId=${targetCourseId}` : "/forum",
        urgencyLevel,
        urgencyLabel,
        isOverdue,
        score,
      });
    });

    // Phân loại riêng theo mảng để đảm bảo cân bằng Fair Queueing (không để bài chấm nuốt trọn thảo luận)
    const scoredGrading = allScoredTasks
      .filter((t) => t.type === "grading")
      .sort((a, b) => b.score - a.score);
    const scoredQA = allScoredTasks
      .filter((t) => t.type === "video_qa")
      .sort((a, b) => b.score - a.score);

    // Fair Queueing: lấy top 3 bài chấm + top 2 hỏi đáp khẩn cấp nhất cho chế độ Tất cả
    const mixedTopTasks: ScoredTask[] = [];
    const topG = scoredGrading.slice(0, 3);
    const topQ = scoredQA.slice(0, 2);
    mixedTopTasks.push(...topG, ...topQ);

    const remainingG = scoredGrading.slice(3);
    const remainingQ = scoredQA.slice(2);
    const remainingAll = [...remainingG, ...remainingQ].sort((a, b) => b.score - a.score);

    if (mixedTopTasks.length < 5) {
      mixedTopTasks.push(...remainingAll.slice(0, 5 - mixedTopTasks.length));
    }
    mixedTopTasks.sort((a, b) => b.score - a.score);

    // Gộp tất cả các việc vào pool để khi chuyển tab Chấm bài hoặc Hỏi đáp vẫn có đầy đủ danh sách
    const fullTasksPool = [
      ...mixedTopTasks,
      ...remainingAll.filter((t) => !mixedTopTasks.some((m) => m.id === t.id)),
    ];
    const tasks: OverviewActionTask[] = fullTasksPool.map(({ score: _score, ...rest }) => rest);

    const totalOverdueGrading = pendingGrading.filter((item) => {
      const submittedMs = item.submittedAt ? new Date(item.submittedAt).getTime() : 0;
      const hoursElapsed = submittedMs > 0 ? Math.floor((nowMs - submittedMs) / (3600 * 1000)) : 0;
      return hoursElapsed >= 48;
    }).length;

    return {
      overviewActionTasks: tasks,
      totalOverdueTasksCount: totalOverdueGrading,
      overdueGradingByCourseId: overdueByCourse,
    };
  }, [allGradingItems, allThreads, courses, currentTimeMs]);

  const pendingGradingByCourseId = useMemo(() => {
    const map = new Map<string, number>();
    allGradingItems.forEach((item) => {
      if (item.status !== GradingQueueStatus.GRADED && item.courseId) {
        map.set(item.courseId, (map.get(item.courseId) || 0) + 1);
      }
    });
    return map;
  }, [allGradingItems]);

  const pendingQaByCourseId = useMemo(() => {
    const map = new Map<string, number>();
    allThreads.forEach((th) => {
      const r = (th.authorRole || "").toUpperCase();
      const isStaff =
        r.includes("INSTRUCTOR") ||
        r.includes("GIẢNG VIÊN") ||
        r === "2" ||
        r.includes("TA") ||
        r === "3" ||
        r.includes("ADMIN");
      const titleLower = th.title.trim().toLowerCase();
      const isAnnouncement =
        titleLower.startsWith("[thông báo]") ||
        titleLower.startsWith("[thong bao]") ||
        titleLower.startsWith("[announcement]");
      const hasStaffReply = th.replies?.some((reply) => reply.isStaffAnswer);
      if (!th.isStaffPinned && !isStaff && !isAnnouncement && !hasStaffReply && th.courseId) {
        map.set(th.courseId, (map.get(th.courseId) || 0) + 1);
      }
    });
    return map;
  }, [allThreads]);

  // Danh sách toàn bộ học viên kèm nhịp độ học tập trên TẤT CẢ các khóa học
  const allPacingStudents = useMemo<StudentPacingRecord[]>(() => {
    const result: StudentPacingRecord[] = [];
    const nowMs = currentTimeMs > 0 ? currentTimeMs : 0;

    courses.forEach((course) => {
      const an = analyticsByCourseId.get(course.id);
      if (!an?.students || an.students.length === 0) return;

      const totalWeeks = course.weekModules?.length || 2;
      const courseDurationDays = Math.max(14, totalWeeks * 7);
      let courseTotalItems = 0;
      let courseEstimatedMinutes = 0;
      for (const wm of course.weekModules || []) {
        for (const lesson of wm.lessons || []) {
          for (const item of lesson.items || []) {
            courseTotalItems += 1;
            courseEstimatedMinutes +=
              item.estimatedMinutes && item.estimatedMinutes > 0 ? item.estimatedMinutes : 10;
          }
        }
      }

      an.students.forEach((st) => {
        let pace: "AHEAD" | "ON_TRACK" | "BEHIND" = "ON_TRACK";
        let paceDescription = "Bám sát tiến độ tuần học";

        const enrolledMs = st.enrolledAt ? new Date(st.enrolledAt).getTime() : nowMs;
        const daysElapsed = Math.max(0, Math.floor((nowMs - enrolledMs) / (1000 * 60 * 60 * 24)));
        const expectedProgressPct = Math.min(
          100,
          Math.round((daysElapsed / courseDurationDays) * 100),
        );

        if (st.enrollmentType === "AUDIT") {
          pace = "ON_TRACK";
          paceDescription = "Học tự do (Audit Mode — không áp dụng deadline)";
        } else if (st.progressPercent >= 100) {
          pace = "AHEAD";
          paceDescription = "Đã hoàn thành toàn diện khóa học";
        } else if (st.progressPercent >= 80 || st.progressPercent >= expectedProgressPct + 20) {
          pace = "AHEAD";
          paceDescription = "Học nhanh hơn tiến độ đề xuất";
        } else if (
          st.progressPercent < Math.max(25, expectedProgressPct - 25) ||
          (daysElapsed > courseDurationDays && st.progressPercent < 75)
        ) {
          pace = "BEHIND";
          paceDescription = "Có nguy cơ chậm tiến độ, cần khích lệ học";
        }

        const currentWeekNumber = Math.max(
          1,
          Math.min(totalWeeks, Math.ceil((st.progressPercent / 100) * totalWeeks)),
        );
        const currentWeekTitle =
          course.weekModules?.find((w) => w.weekNumber === currentWeekNumber)?.title ||
          `Tuần ${currentWeekNumber}`;
        const lastAccessedMs = st.lastAccessedAt ? new Date(st.lastAccessedAt).getTime() : 0;
        const daysInactive =
          lastAccessedMs > 0 && nowMs > lastAccessedMs
            ? Math.floor((nowMs - lastAccessedMs) / (1000 * 60 * 60 * 24))
            : 0;
        const resolvedTotalItems = st.totalCourseItems > 0 ? st.totalCourseItems : courseTotalItems;
        const resolvedCompletedItems =
          st.totalCourseItems > 0
            ? st.completedItemsCount
            : resolvedTotalItems > 0
              ? Math.round((st.progressPercent / 100) * resolvedTotalItems)
              : 0;

        result.push({
          id: st.userId,
          name: st.userName || "Học viên",
          email: st.userEmail || "",
          courseId: course.id,
          courseTitle: course.title,
          progressPercent: Math.round(st.progressPercent),
          currentLesson:
            st.lastAccessedItemTitle ||
            (st.progressPercent >= 100
              ? "Đã hoàn thành toàn bộ khóa học"
              : `Tiến độ ${Math.round(st.progressPercent)}% đề cương`),
          currentWeekNumber,
          currentWeekTitle,
          lastActive: formatLastActiveLabel(st.lastAccessedAt, nowMs),
          daysInactive,
          isInactive: isInactiveOver7Days(st.lastAccessedAt, nowMs),
          pace,
          paceDescription,
          bottleneckStuck: pace === "BEHIND",
          enrolledAt: st.enrolledAt,
          enrollmentType: st.enrollmentType,
          totalTimeSpentSeconds: st.totalTimeSpentSeconds,
          quizScore:
            st.quizAttemptsCount && st.quizAttemptsCount > 0
              ? Number(st.averageQuizScore.toFixed(1))
              : undefined,
          quizAttemptsCount: st.quizAttemptsCount,
          isInCooldown: st.isInCooldown,
          cooldownUntil: st.cooldownUntil,
          peerReviewDutyStatus: st.peerReviewDutyStatus,
          isPeerReviewOverdue: st.isPeerReviewOverdue,
          completedItemsCount: resolvedCompletedItems,
          totalCourseItems: resolvedTotalItems,
          courseEstimatedMinutes,
          dailyActivities: st.dailyActivities,
          currentStreak: st.currentStreak,
          longestStreak: st.longestStreak,
        });
      });
    });

    return result;
  }, [courses, analyticsByCourseId, currentTimeMs]);

  // Bộ chỉ số tổng hợp tỷ trọng nhịp độ học tập toàn hệ thống
  const pacingCohortSummary = useMemo(() => {
    const total = allPacingStudents.length;
    const ahead = allPacingStudents.filter((s) => s.pace === "AHEAD").length;
    const onTrack = allPacingStudents.filter((s) => s.pace === "ON_TRACK").length;
    const behind = allPacingStudents.filter((s) => s.pace === "BEHIND").length;

    return {
      total,
      aheadCount: ahead,
      aheadPercent: total > 0 ? Math.round((ahead / total) * 100) : 0,
      onTrackCount: onTrack,
      onTrackPercent: total > 0 ? Math.round((onTrack / total) * 100) : 0,
      behindCount: behind,
      behindPercent: total > 0 ? Math.round((behind / total) * 100) : 0,
    };
  }, [allPacingStudents]);

  const totalPendingGradingCount = useMemo(() => {
    const instructorCourseIds = new Set(courses.map((c) => c.id));
    return allGradingItems.filter(
      (i) =>
        i.status !== GradingQueueStatus.GRADED &&
        (courses.length === 0 || instructorCourseIds.has(i.courseId)),
    ).length;
  }, [allGradingItems, courses]);

  const totalPendingQaCount = useMemo(() => {
    const instructorCourseIds = new Set(courses.map((c) => c.id));
    return allThreads.filter((th) => {
      if (courses.length > 0 && !instructorCourseIds.has(th.courseId)) return false;
      const r = (th.authorRole || "").toUpperCase();
      const isStaff =
        r.includes("INSTRUCTOR") ||
        r.includes("GIẢNG VIÊN") ||
        r === "2" ||
        r.includes("TA") ||
        r === "3" ||
        r.includes("ADMIN");
      const titleLower = th.title.trim().toLowerCase();
      const isAnnouncement =
        titleLower.startsWith("[thông báo]") ||
        titleLower.startsWith("[thong bao]") ||
        titleLower.startsWith("[announcement]");
      const hasStaffReply = th.replies?.some((reply) => reply.isStaffAnswer);
      return !th.isStaffPinned && !isStaff && !isAnnouncement && !hasStaffReply;
    }).length;
  }, [allThreads, courses]);

  const totalPendingTasksCount = totalPendingGradingCount + totalPendingQaCount;

  return {
    analyticsByCourseId,
    courseStudentCounts,
    totalStudentsAllCourses,
    paidStudentsAllCourses,
    auditStudentsAllCourses,
    allCompletedStudentsList,
    totalCertificatesAllCourses,
    enrichedCoursesForComparison,
    overviewReviews,
    avgRatingAllCourses,
    totalReviewsAllCourses,
    avgCompletionRateAllCourses,
    totalLearningHoursAllCourses,
    paidLearningHoursAllCourses,
    auditLearningHoursAllCourses,
    growthPercent,
    overviewActionTasks,
    totalPendingTasksCount,
    totalPendingGradingCount,
    totalPendingQaCount,
    totalOverdueTasksCount,
    overdueGradingByCourseId,
    pendingGradingByCourseId,
    pendingQaByCourseId,
    allPacingStudents,
    pacingCohortSummary,
  };
}
