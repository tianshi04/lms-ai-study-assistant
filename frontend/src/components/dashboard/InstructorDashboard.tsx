"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { useInstructorCoursesQuery } from "@/lib/query_hooks";
import { InstructorExecutiveToolbar } from "./instructor/components/InstructorExecutiveToolbar";
import { InstructorKpiRibbon } from "./instructor/components/InstructorKpiRibbon";
import { InstructorOverviewView } from "./instructor/views/InstructorOverviewView";
import { useInstructorOverviewData } from "./instructor/hooks/useInstructorOverviewData";

export type { TimeDataPoint } from "./instructor/types";

const OrganizationMembersModal = dynamic(
  () =>
    import("@/components/identity/OrganizationMembersModal").then(
      (m) => m.OrganizationMembersModal,
    ),
  { ssr: false },
);

const InstructorPacingModal = dynamic(
  () => import("./InstructorPacingModal").then((m) => m.InstructorPacingModal),
  { ssr: false },
);

export function InstructorDashboard({ userName }: { userName: string }) {
  const router = useRouter();
  const [isOrgModalOpen, setIsOrgModalOpen] = useState(false);
  const { data: courses = [], isLoading: loadingCourses } = useInstructorCoursesQuery(50);

  // Modal nhịp độ toàn hệ thống
  const [isPacingModalOpen, setIsPacingModalOpen] = useState(false);
  const [pacingModalCategory, setPacingModalCategory] = useState<
    "ALL" | "AHEAD" | "ON_TRACK" | "BEHIND"
  >("ALL");

  const [currentTimeMs] = useState(() => Date.now());

  // Dữ liệu Tổng quan toàn bộ các khóa giảng dạy
  const overviewData = useInstructorOverviewData({
    courses,
    enabled: true,
    currentTimeMs,
  });

  // Chọn 1 khóa học trong bảng đối sánh -> mở thẳng tab Học viên & Phân tích của khóa đó
  const handleSelectCourse = (courseId: string) => {
    router.push(`/studio/courses/${courseId}/learners`);
  };

  return (
    <main className="w-full flex-1 bg-background text-foreground min-h-screen pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* TẦNG 1: EXECUTIVE TOOLBAR */}
        <InstructorExecutiveToolbar
          userName={userName}
          coursesCount={courses.length}
          onOpenOrgModal={() => setIsOrgModalOpen(true)}
        />

        {/* TẦNG 2: KPI RIBBON (TOÀN BỘ KHÓA GIẢNG DẠY) */}
        <InstructorKpiRibbon
          viewMode="all"
          totalStudents={overviewData.totalStudentsAllCourses}
          avgCompletionRate={overviewData.avgCompletionRateAllCourses}
          avgRating={overviewData.avgRatingAllCourses}
          reviewCount={overviewData.totalReviewsAllCourses}
          totalCertificates={overviewData.totalCertificatesAllCourses}
          paidStudentsCount={overviewData.paidStudentsAllCourses}
          auditStudentsCount={overviewData.auditStudentsAllCourses}
          paidLearningHours={overviewData.paidLearningHoursAllCourses}
          auditLearningHours={overviewData.auditLearningHoursAllCourses}
          loading={loadingCourses}
        />

        {/* TẦNG 3: TỔNG QUAN ĐA KHÓA */}
        <InstructorOverviewView
          courses={courses}
          activeCourse={courses[0] || null}
          onSelectCourse={handleSelectCourse}
          analyticsByCourseId={overviewData.analyticsByCourseId}
          pendingGradingByCourseId={overviewData.pendingGradingByCourseId}
          overdueGradingByCourseId={overviewData.overdueGradingByCourseId}
          pendingQaByCourseId={overviewData.pendingQaByCourseId}
          overviewActionTasks={overviewData.overviewActionTasks}
          totalPendingTasksCount={overviewData.totalPendingTasksCount}
          totalPendingGradingCount={overviewData.totalPendingGradingCount}
          totalPendingQaCount={overviewData.totalPendingQaCount}
          totalOverdueTasksCount={overviewData.totalOverdueTasksCount}
          overviewReviews={overviewData.overviewReviews}
          avgRatingAllCourses={overviewData.avgRatingAllCourses}
          totalStudentsAllCourses={overviewData.totalStudentsAllCourses}
          totalCertificatesAllCourses={overviewData.totalCertificatesAllCourses}
          allCompletedStudentsList={overviewData.allCompletedStudentsList}
          pacingCohortSummary={overviewData.pacingCohortSummary}
          onOpenPacingModal={(cat) => {
            setPacingModalCategory(cat || "ALL");
            setIsPacingModalOpen(true);
          }}
          enrichedCoursesForComparison={overviewData.enrichedCoursesForComparison}
        />
      </div>

      {isOrgModalOpen && (
        <OrganizationMembersModal
          isOpen={isOrgModalOpen}
          onClose={() => setIsOrgModalOpen(false)}
          organizationId="org-coursera-partner-default"
        />
      )}

      {isPacingModalOpen && (
        <InstructorPacingModal
          open={isPacingModalOpen}
          onOpenChange={setIsPacingModalOpen}
          initialCategory={pacingModalCategory}
          students={overviewData.allPacingStudents}
          bottleneckWeek={null}
        />
      )}
    </main>
  );
}
