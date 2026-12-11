"use client";

import { use, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { GraduationCap, Users } from "lucide-react";
import { useCourseDetailQuery, useInstructorAnalyticsQuery } from "@/lib/query_hooks";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { InstructorSpecificStudentTable } from "@/components/dashboard/instructor/components/InstructorSpecificStudentTable";
import { useInstructorCourseData } from "@/components/dashboard/instructor/hooks/useInstructorCourseData";
import type { StudentWithPacing } from "@/components/dashboard/instructor/types";
import type { StudentDetailRecord } from "@/components/dashboard/InstructorStudentDetailModal";
import {
  formatLastActiveLabel,
  isInactiveOver7Days,
} from "@/components/dashboard/student-dossier/dossier_helpers";

const InstructorStudentDetailModal = dynamic(
  () =>
    import("@/components/dashboard/InstructorStudentDetailModal").then(
      (m) => m.InstructorStudentDetailModal,
    ),
  { ssr: false },
);

const InstructorBulkReminderModal = dynamic(
  () =>
    import("@/components/dashboard/InstructorBulkReminderModal").then(
      (m) => m.InstructorBulkReminderModal,
    ),
  { ssr: false },
);

function CourseLearnersRosterContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [currentTimeMs] = useState(() => Date.now());
  const [nudgedStudentIds, setNudgedStudentIds] = useState<Set<string>>(() => new Set());
  const [selectedStudentForDetail, setSelectedStudentForDetail] =
    useState<StudentDetailRecord | null>(null);
  const [isStudentDetailModalOpen, setIsStudentDetailModalOpen] = useState(false);
  const [isBulkReminderModalOpen, setIsBulkReminderModalOpen] = useState(false);

  // Bộ lọc danh sách học viên
  const [studentStatusFilter, setStudentStatusFilter] = useState<
    "ALL" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE"
  >("ALL");
  const [studentPacingFilter, setStudentPacingFilter] = useState<
    "ALL" | "AHEAD" | "ON_TRACK" | "BEHIND"
  >("ALL");
  const [studentTierFilter, setStudentTierFilter] = useState<"ALL" | "PAID" | "AUDIT">("ALL");
  const [studentSearchQuery, setStudentSearchQuery] = useState("");

  const { data: courseRes, isLoading: loadingCourse } = useCourseDetailQuery(courseId, {
    enabled: Boolean(courseId),
  });
  const activeCourse = courseRes?.course ?? null;

  const {
    data: analytics,
    isLoading: loadingAnalytics,
    isError,
    error,
    refetch,
  } = useInstructorAnalyticsQuery(courseId, {
    enabled: Boolean(courseId),
  });

  const courseData = useInstructorCourseData({
    activeCourse,
    analytics,
    currentTimeMs,
  });

  const handleSelectTierFilter = (tier: "ALL" | "PAID" | "AUDIT") => {
    setStudentTierFilter(tier);
    if (tier === "AUDIT" && studentStatusFilter === "COMPLETED") {
      setStudentStatusFilter("ALL");
    }
  };

  const handleSelectStatusFilter = (status: "ALL" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE") => {
    setStudentStatusFilter(status);
    if (status === "COMPLETED" && studentTierFilter === "AUDIT") {
      setStudentTierFilter("ALL");
    }
  };

  const handleClearFilters = () => {
    setStudentPacingFilter("ALL");
    setStudentStatusFilter("ALL");
    setStudentTierFilter("ALL");
    setStudentSearchQuery("");
  };

  const filteredStudents = useMemo(() => {
    return courseData.rawStudentsWithPacing.filter((student) => {
      if (studentStatusFilter === "IN_PROGRESS" && student.progressPercent >= 100) return false;
      if (studentStatusFilter === "COMPLETED" && student.progressPercent < 100) return false;
      if (studentStatusFilter === "OVERDUE" && student.pace !== "BEHIND") return false;

      if (studentTierFilter === "PAID" && student.enrollmentType === "AUDIT") return false;
      if (studentTierFilter === "AUDIT" && student.enrollmentType !== "AUDIT") return false;

      if (studentPacingFilter !== "ALL" && student.pace !== studentPacingFilter) return false;

      if (studentSearchQuery.trim()) {
        const q = studentSearchQuery.trim().toLowerCase();
        const matchName = student.userName.toLowerCase().includes(q);
        const matchEmail = student.userEmail.toLowerCase().includes(q);
        const matchId = student.userId.toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchId) return false;
      }

      return true;
    });
  }, [
    courseData.rawStudentsWithPacing,
    studentStatusFilter,
    studentTierFilter,
    studentPacingFilter,
    studentSearchQuery,
  ]);

  const { activeCourseItemWeekMap, activeCourseEstimatedMinutes } = useMemo(() => {
    const map = new Map<string, number>();
    let totalEstMinutes = 0;
    for (const wk of activeCourse?.weekModules || []) {
      const wkNum = wk.weekNumber || 1;
      for (const lesson of wk.lessons || []) {
        for (const item of lesson.items || []) {
          map.set(item.id, wkNum);
          totalEstMinutes +=
            item.estimatedMinutes && item.estimatedMinutes > 0 ? item.estimatedMinutes : 10;
        }
      }
    }
    return { activeCourseItemWeekMap: map, activeCourseEstimatedMinutes: totalEstMinutes };
  }, [activeCourse]);

  const rosterDetailRecords = useMemo<StudentDetailRecord[]>(() => {
    const weeks = courseData.calculatedWeeks;
    const totalItems = courseData.totalItemsInActiveCourse;
    return courseData.rawStudentsWithPacing.map((student) => {
      const isDone = student.progressPercent >= 100;
      const studentWeekNum = isDone
        ? weeks.length || 1
        : Math.min(
            weeks.length || 1,
            Math.floor((student.progressPercent / 100) * (weeks.length || 1)) + 1,
          );
      const currentWeekTitle =
        weeks.find((w) => w.weekNumber === studentWeekNum)?.title || `Tuần ${studentWeekNum}`;

      return {
        userId: student.userId,
        userName: student.userName,
        userEmail: student.userEmail,
        progressPercent: student.progressPercent,
        pace: student.pace,
        enrolledAt: student.enrolledAt,
        enrollmentType: student.enrollmentType,
        totalTimeSpentSeconds: student.totalTimeSpentSeconds,
        currentWeekNumber: studentWeekNum,
        currentWeekTitle,
        currentLessonTitle: student.lastAccessedItemTitle || undefined,
        quizScore:
          student.quizAttemptsCount && student.quizAttemptsCount > 0
            ? Number(student.averageQuizScore.toFixed(1))
            : undefined,
        quizAttemptsCount: student.quizAttemptsCount,
        isInCooldown: student.isInCooldown,
        cooldownUntil: student.cooldownUntil,
        peerReviewDutyStatus: student.peerReviewDutyStatus,
        isPeerReviewOverdue: student.isPeerReviewOverdue,
        lastActiveTime: formatLastActiveLabel(student.lastAccessedAt, currentTimeMs),
        isInactive: isInactiveOver7Days(student.lastAccessedAt, currentTimeMs),
        isCompleted: isDone,
        completedItemsCount:
          student.totalCourseItems > 0
            ? student.completedItemsCount
            : totalItems > 0
              ? Math.round((student.progressPercent / 100) * totalItems)
              : 0,
        totalCourseItems: student.totalCourseItems > 0 ? student.totalCourseItems : totalItems,
        courseEstimatedMinutes: activeCourseEstimatedMinutes,
        dailyActivities: student.dailyActivities,
        currentStreak: student.currentStreak,
        longestStreak: student.longestStreak,
        courseId: activeCourse?.id || courseId,
        courseTitle: activeCourse?.title,
      };
    });
  }, [
    activeCourse?.id,
    activeCourse?.title,
    activeCourseEstimatedMinutes,
    courseData.calculatedWeeks,
    courseData.rawStudentsWithPacing,
    courseData.totalItemsInActiveCourse,
    courseId,
    currentTimeMs,
  ]);

  const handleNudgeStudent = (student: StudentWithPacing) => {
    const matched = rosterDetailRecords.find((r) => r.userId === student.userId);
    if (matched) {
      setSelectedStudentForDetail(matched);
      setIsStudentDetailModalOpen(true);
    }
  };

  const isLoading = loadingCourse || loadingAnalytics;
  const totalStudents = courseData.rawStudents.length;
  const paidCount = analytics?.paidStudentsCount ?? courseData.paidStudentsCount;
  const auditCount = analytics?.auditStudentsCount ?? courseData.auditStudentsCount;
  const completedCount = courseData.completedStudents.length;

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Compact Studio Header */}
        <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Users className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-foreground tracking-tight">
                Danh sách Học viên
              </h1>
              {!isLoading && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge variant="muted" size="sm">
                    {totalStudents} học viên
                  </Badge>
                  <Badge variant="secondary" size="sm">
                    {paidCount} chính thức
                  </Badge>
                  {auditCount > 0 && (
                    <Badge variant="outlined" size="sm">
                      {auditCount} học thử
                    </Badge>
                  )}
                  <Badge variant="success" size="sm">
                    {completedCount} hoàn thành
                  </Badge>
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Quản lý thông tin học viên ghi danh, lọc theo gói học, trạng thái hoàn thành và xem hồ
              sơ chi tiết từng học viên.
            </p>
          </div>

          <Button
            variant="outlined"
            size="sm"
            render={<Link href={`/studio/courses/${courseId}/gradebook`} />}
            className="gap-1.5 shrink-0"
          >
            <GraduationCap className="size-4" aria-hidden="true" />
            <span>Mở Sổ điểm</span>
          </Button>
        </div>

        {/* Focused Student Roster Table */}
        {isLoading ? (
          <div
            aria-busy="true"
            className="bg-card rounded-2xl border border-border p-6 space-y-4 shadow-sm"
          >
            <span className="sr-only" aria-live="polite">
              Đang tải danh sách học viên…
            </span>
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-border">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-9 w-64" />
            </div>
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-2">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <Skeleton className="size-9 shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-40 max-w-full" />
                    <Skeleton className="h-3 w-56 max-w-full" />
                  </div>
                </div>
                <Skeleton className="h-5 w-24 shrink-0" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <ErrorState
            title="Không thể tải danh sách học viên"
            description={error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ."}
            onRetry={() => void refetch()}
          />
        ) : (
          <InstructorSpecificStudentTable
            filteredStudents={filteredStudents}
            rawStudentsWithPacing={courseData.rawStudentsWithPacing}
            coursePacingCounts={courseData.coursePacingCounts}
            studentPacingFilter={studentPacingFilter}
            onChangeStudentPacingFilter={setStudentPacingFilter}
            studentStatusFilter={studentStatusFilter}
            onChangeStudentStatusFilter={handleSelectStatusFilter}
            studentTierFilter={studentTierFilter}
            onChangeStudentTierFilter={handleSelectTierFilter}
            studentSearchQuery={studentSearchQuery}
            onChangeStudentSearchQuery={setStudentSearchQuery}
            selectedDayFilter={null}
            selectedWeekFilter={null}
            onClearFilters={handleClearFilters}
            calculatedWeeks={courseData.calculatedWeeks}
            totalItemsInActiveCourse={courseData.totalItemsInActiveCourse}
            currentTimeMs={currentTimeMs}
            nudgedSpecificStudentIds={nudgedStudentIds}
            onNudgeStudent={handleNudgeStudent}
            onNudgeAllBehind={() => setIsBulkReminderModalOpen(true)}
            onSelectStudentForDetail={(record) => {
              const matched = rosterDetailRecords.find((r) => r.userId === record.userId);
              setSelectedStudentForDetail(matched ?? record);
              setIsStudentDetailModalOpen(true);
            }}
          />
        )}
      </main>

      {isStudentDetailModalOpen && (
        <InstructorStudentDetailModal
          open={isStudentDetailModalOpen}
          onOpenChange={setIsStudentDetailModalOpen}
          student={selectedStudentForDetail}
          students={rosterDetailRecords}
          onSelectStudent={setSelectedStudentForDetail}
          itemWeekMap={activeCourseItemWeekMap}
          courseTitle={activeCourse?.title || "Khóa học"}
          courseId={activeCourse?.id || courseId}
          nudgedStudentIds={nudgedStudentIds}
          isNudged={
            selectedStudentForDetail ? nudgedStudentIds.has(selectedStudentForDetail.userId) : false
          }
          onSendReminder={(studentId) => {
            setNudgedStudentIds((prev) => new Set(prev).add(studentId));
          }}
        />
      )}

      {isBulkReminderModalOpen && activeCourse && (
        <InstructorBulkReminderModal
          key={`${activeCourse.id}-bulk`}
          open={isBulkReminderModalOpen}
          onOpenChange={setIsBulkReminderModalOpen}
          courseId={activeCourse.id}
          courseTitle={activeCourse.title}
          students={courseData.rawStudentsWithPacing
            .filter((s) => s.pace === "BEHIND")
            .map((s) => ({
              userId: s.userId,
              userName: s.userName,
              userEmail: s.userEmail,
              progressPercent: s.progressPercent,
              pace: s.pace,
              paceDesc: s.paceDesc,
              courseId: activeCourse.id,
              courseTitle: activeCourse.title,
            }))}
          bottleneckWeek={courseData.bottleneckWeek}
          onSuccess={(studentIds) => {
            setNudgedStudentIds((prev) => {
              const next = new Set(prev);
              studentIds.forEach((id) => next.add(id));
              return next;
            });
          }}
        />
      )}
    </div>
  );
}

export default function InstructorLearnersPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center gap-3 text-muted-foreground">
          <Progress.Circular size="md" />
          <span className="text-sm font-medium">Đang tải danh sách học viên…</span>
        </div>
      }
    >
      <CourseLearnersRosterContent params={params} />
    </Suspense>
  );
}
