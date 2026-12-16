"use client";

import React, { useState, useMemo } from "react";
import { BarChart3, TrendingDown, Award, Flame } from "lucide-react";
import type { Course, InstructorAnalytics } from "@/gen/catalog/v1/catalog_pb";
import { InstructorSplineChart } from "../../InstructorSplineChart";
import { InstructorDateRangeForm } from "../components/InstructorDateRangeForm";
import { InstructorCourseComparisonTab } from "../components/InstructorCourseComparisonTab";
import { InstructorCertificatesTab } from "../components/InstructorCertificatesTab";
import { InstructorPacingCohortsCard } from "../components/InstructorPacingCohortsCard";
import { InstructorRecentReviewsCard } from "../components/InstructorRecentReviewsCard";
import { InstructorActionTasksCard } from "../components/InstructorActionTasksCard";
import { InstructorActivityHeatmap } from "../components/InstructorActivityHeatmap";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Tabs } from "@/components/ui/Tabs";
import { useInstructorActivityTimelineQuery } from "@/lib/queries/useCatalogQueries";
import { formatTimelineToSplineData } from "../utils/time_labels";
import type {
  OverviewActionTask,
  OverviewReview,
  OverviewCertificate,
  EnrichedCourseComparisonItem,
} from "../types";

export interface InstructorOverviewViewProps {
  courses: Course[];
  activeCourse: Course | null;
  onSelectCourse: (courseId: string) => void;
  analyticsByCourseId: Map<string, InstructorAnalytics | null | undefined>;
  pendingGradingByCourseId: Map<string, number>;
  pendingQaByCourseId: Map<string, number>;
  overviewActionTasks: OverviewActionTask[];
  totalPendingTasksCount?: number;
  totalPendingGradingCount?: number;
  totalPendingQaCount?: number;
  totalOverdueTasksCount?: number;
  overdueGradingByCourseId?: Map<string, number>;
  overviewReviews: OverviewReview[];
  avgRatingAllCourses: string | number;
  totalStudentsAllCourses: number;
  totalCertificatesAllCourses: number;
  allCompletedStudentsList: OverviewCertificate[];
  pacingCohortSummary: {
    total: number;
    aheadCount: number;
    aheadPercent: number;
    onTrackCount: number;
    onTrackPercent: number;
    behindCount: number;
    behindPercent: number;
  };
  onOpenPacingModal: (category?: "ALL" | "AHEAD" | "ON_TRACK" | "BEHIND") => void;
  enrichedCoursesForComparison: EnrichedCourseComparisonItem[];
  isLoadingAnalytics?: boolean;
  isLoadingReviews?: boolean;
  isLoadingGrading?: boolean;
  isLoadingQa?: boolean;
}

export function InstructorOverviewView({
  courses: _courses,
  activeCourse: _activeCourse,
  onSelectCourse,
  analyticsByCourseId: _analyticsByCourseId,
  pendingGradingByCourseId: _pendingGradingByCourseId,
  pendingQaByCourseId: _pendingQaByCourseId,
  overviewActionTasks,
  totalPendingTasksCount,
  totalPendingGradingCount,
  totalPendingQaCount,
  totalOverdueTasksCount = 0,
  overdueGradingByCourseId: _overdueGradingByCourseId,
  overviewReviews,
  avgRatingAllCourses,
  totalStudentsAllCourses,
  totalCertificatesAllCourses,
  allCompletedStudentsList,
  pacingCohortSummary,
  onOpenPacingModal,
  enrichedCoursesForComparison,
  isLoadingAnalytics = false,
  isLoadingReviews = false,
  isLoadingGrading = false,
  isLoadingQa = false,
}: InstructorOverviewViewProps) {
  // Tab biểu đồ ở chế độ tất cả môn: "trend" | "heatmap" | "compare" | "certs"
  const [allChartTab, setAllChartTab] = useState<"trend" | "heatmap" | "compare" | "certs">(
    "trend",
  );
  const [chartDateRange, setChartDateRange] = useState("7d");
  const [chartLearnerFilter, setChartLearnerFilter] = useState<
    "all" | "paid_in_progress" | "paid_completed" | "audit" | "paid" | "in_progress" | "completed"
  >("all");
  const [selectedDayFilter, setSelectedDayFilter] = useState<{ day: string; date: string } | null>(
    null,
  );

  const [compareSortBy, setCompareSortBy] = useState<"rate" | "students" | "rating">("rate");

  const [customStartDate, setCustomStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split("T")[0];
  });
  const [customEndDate, setCustomEndDate] = useState(() => {
    return new Date().toISOString().split("T")[0];
  });

  // Truy vấn dữ liệu chuỗi thời gian hoạt động thực tế từ database
  const { data: activityTimelineData, isPending: isPendingTimeline } =
    useInstructorActivityTimelineQuery({
      courseId: "",
      dateRange: chartDateRange,
      startDate: customStartDate,
      endDate: customEndDate,
      learnerFilter: chartLearnerFilter,
    });

  // Dữ liệu biểu đồ từ API thực tế 100% (Zero-Fallback & No Mock Math.sin)
  const allCoursesWeekDaysData = useMemo(() => {
    return formatTimelineToSplineData(
      activityTimelineData?.timeline,
      chartDateRange,
      customStartDate,
      customEndDate,
    );
  }, [activityTimelineData?.timeline, chartDateRange, customStartDate, customEndDate]);

  // Thống kê nhanh dữ liệu chuỗi hoạt động để lấp đầy không gian và tăng giá trị thông tin
  const splineSummary = useMemo(() => {
    let totalAccess = 0;
    let totalCompleted = 0;
    let peakCount = 0;
    let peakLabel = "";

    allCoursesWeekDaysData.forEach((d) => {
      totalAccess += d.count || 0;
      totalCompleted += d.completed || 0;
      if (d.count > peakCount) {
        peakCount = d.count;
        peakLabel = d.fullDateLabel || d.day;
      }
    });

    return {
      totalAccess,
      totalCompleted,
      peakCount,
      peakLabel: peakLabel || "Chưa có đỉnh",
    };
  }, [allCoursesWeekDaysData]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* CỘT TRÁI (8/12 - 67%): BIỂU ĐỒ TOÀN HỆ THỐNG & BẢNG SO SÁNH KHÓA HỌC */}
      <div className="lg:col-span-8 space-y-5">
        {/* Card 1: Khung Biểu Đồ Hoạt Động Toàn Sàn */}
        <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 overflow-hidden">
          <div className="flex flex-col gap-3">
            {/* Hàng trên: Tabs biểu đồ (Trái) + Bộ lọc thời gian & nhóm học viên (Phải) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <Tabs.Root
                value={allChartTab}
                onValueChange={(val) =>
                  setAllChartTab(val as "trend" | "heatmap" | "compare" | "certs")
                }
              >
                <Tabs.List className="border-b-0 flex flex-wrap items-center gap-1 p-1 rounded-xl bg-surface-container-low border border-border/70 w-full sm:w-fit max-w-full">
                  <Tabs.Tab
                    value="trend"
                    className="py-1.5 px-2.5 rounded-lg text-xs font-medium mb-0 after:hidden transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground data-[selected]:bg-card data-[selected]:text-foreground data-[selected]:shadow-2xs data-[selected]:font-semibold"
                  >
                    <BarChart3 className="size-3.5" aria-hidden="true" />
                    <span>Hoạt động</span>
                  </Tabs.Tab>

                  <Tabs.Tab
                    value="heatmap"
                    className="py-1.5 px-2.5 rounded-lg text-xs font-medium mb-0 after:hidden transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground data-[selected]:bg-card data-[selected]:text-foreground data-[selected]:shadow-2xs data-[selected]:font-semibold"
                  >
                    <Flame className="size-3.5" aria-hidden="true" />
                    <span>Khung giờ học</span>
                  </Tabs.Tab>

                  <Tabs.Tab
                    value="compare"
                    className="py-1.5 px-2.5 rounded-lg text-xs font-medium mb-0 after:hidden transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground data-[selected]:bg-card data-[selected]:text-foreground data-[selected]:shadow-2xs data-[selected]:font-semibold"
                  >
                    <TrendingDown className="size-3.5" aria-hidden="true" />
                    <span>Đối sánh môn</span>
                  </Tabs.Tab>

                  <Tabs.Tab
                    value="certs"
                    className="py-1.5 px-2.5 rounded-lg text-xs font-medium mb-0 after:hidden transition-colors flex items-center gap-1.5 shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground data-[selected]:bg-card data-[selected]:text-foreground data-[selected]:shadow-2xs data-[selected]:font-semibold"
                  >
                    <Award className="size-3.5" aria-hidden="true" />
                    <span>Chứng chỉ</span>
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.Root>

              {allChartTab === "trend" || allChartTab === "heatmap" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={chartDateRange}
                    onValueChange={(val) => {
                      if (val) setChartDateRange(String(val));
                    }}
                  >
                    <Select.Trigger
                      aria-label="Chọn khoảng thời gian biểu đồ toàn sàn"
                      className="w-auto h-8 px-2.5 py-0 text-xs font-medium gap-1.5"
                    >
                      <Select.Value>
                        {chartDateRange === "today"
                          ? "Hôm nay"
                          : chartDateRange === "7d"
                            ? "7 ngày gần nhất"
                            : chartDateRange === "this_week"
                              ? "Tuần này"
                              : chartDateRange === "last_week"
                                ? "Tuần trước"
                                : chartDateRange === "this_month"
                                  ? "Tháng này"
                                  : chartDateRange === "last_month"
                                    ? "Tháng trước"
                                    : chartDateRange === "custom"
                                      ? "Chọn thời gian"
                                      : chartDateRange}
                      </Select.Value>
                    </Select.Trigger>
                    <Select.Content className="w-40">
                      <Select.Item value="today" className="text-xs py-1.5">
                        Hôm nay
                      </Select.Item>
                      <Select.Item value="7d" className="text-xs py-1.5">
                        7 ngày gần nhất
                      </Select.Item>
                      <Select.Item value="this_week" className="text-xs py-1.5">
                        Tuần này
                      </Select.Item>
                      <Select.Item value="last_week" className="text-xs py-1.5">
                        Tuần trước
                      </Select.Item>
                      <Select.Item value="this_month" className="text-xs py-1.5">
                        Tháng này
                      </Select.Item>
                      <Select.Item value="last_month" className="text-xs py-1.5">
                        Tháng trước
                      </Select.Item>
                      <Select.Item value="custom" className="text-xs py-1.5">
                        Chọn thời gian
                      </Select.Item>
                    </Select.Content>
                  </Select>

                  <Select
                    value={chartLearnerFilter}
                    onValueChange={(val) => {
                      if (val) {
                        setChartLearnerFilter(
                          val as
                            | "all"
                            | "paid_in_progress"
                            | "paid_completed"
                            | "audit"
                            | "paid"
                            | "in_progress"
                            | "completed",
                        );
                      }
                    }}
                  >
                    <Select.Trigger
                      aria-label="Phân khúc đối tượng học viên vĩ mô"
                      title="Lọc xu hướng phân tích theo nhóm đối tượng học viên trên toàn hệ thống"
                      className="w-auto h-8 px-2.5 py-0 text-xs font-medium gap-1.5"
                    >
                      <Select.Value>
                        {chartLearnerFilter === "all"
                          ? "Tất cả học viên"
                          : chartLearnerFilter === "paid_in_progress"
                            ? "Chính thức · Đang học"
                            : chartLearnerFilter === "paid_completed"
                              ? "Chính thức · Tốt nghiệp"
                              : chartLearnerFilter === "audit"
                                ? "Học viên học thử"
                                : chartLearnerFilter}
                      </Select.Value>
                    </Select.Trigger>
                    <Select.Content className="w-57.5">
                      <Select.Item value="all" className="text-xs py-1.5">
                        Tất cả học viên
                      </Select.Item>
                      <Select.Item value="paid_in_progress" className="text-xs py-1.5">
                        Chính thức · Đang học
                      </Select.Item>
                      <Select.Item value="paid_completed" className="text-xs py-1.5">
                        Chính thức · Tốt nghiệp
                      </Select.Item>
                      <Select.Item value="audit" className="text-xs py-1.5">
                        Học viên học thử
                      </Select.Item>
                    </Select.Content>
                  </Select>
                </div>
              ) : null}
            </div>

            {(allChartTab === "trend" || allChartTab === "heatmap") &&
              chartDateRange === "custom" && (
                <div className="flex justify-end">
                  <InstructorDateRangeForm
                    startDate={customStartDate}
                    endDate={customEndDate}
                    onChange={(s, e) => {
                      setCustomStartDate(s);
                      setCustomEndDate(e);
                    }}
                  />
                </div>
              )}
          </div>

          {/* VÙNG NỘI DUNG BIỂU ĐỒ VỚI CHIỀU CAO TỐI THIỂU CHUẨN HÓA (CHỐNG GIẬT LAYOUT SHIFT) */}
          <div className="min-h-105 transition-opacity duration-200 animate-fade-in">
            {/* Tab 1: Biểu đồ Hoạt động học tập (Đường cong Spline) */}
            {allChartTab === "trend" && (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Lượng học viên hoạt động hàng ngày trên tất cả các khóa học giảng dạy:
                  </span>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="flex items-center gap-1.5">
                      <span className="size-2.5 rounded-full bg-primary" /> Lượt học viên truy cập
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="size-2.5 rounded-full bg-success" /> Lượt hoàn thành bài học
                    </span>
                  </div>
                </div>

                <InstructorSplineChart
                  data={allCoursesWeekDaysData}
                  height={270}
                  isLoading={isPendingTimeline}
                  selectedDay={selectedDayFilter?.day}
                  onSelectDay={(pt) =>
                    setSelectedDayFilter(
                      selectedDayFilter?.day === pt.day ? null : { day: pt.day, date: pt.date },
                    )
                  }
                />

                {/* Hàng tóm tắt nhanh dữ liệu kỳ hoạt động */}
                <dl className="grid grid-cols-1 sm:grid-cols-3 pt-3 border-t border-border/70 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
                  <div className="py-2 sm:py-0 sm:pr-4 flex items-baseline justify-between sm:block">
                    <dt className="text-xs text-muted-foreground font-medium">
                      Tổng lượt truy cập
                    </dt>
                    <dd className="min-h-5 flex items-center text-sm font-semibold text-foreground tabular-nums sm:mt-0.5">
                      {isPendingTimeline ? (
                        <Skeleton className="h-4 w-16" aria-hidden="true" />
                      ) : (
                        <span className="animate-fade-in">
                          {splineSummary.totalAccess}{" "}
                          <span className="text-xs font-normal text-muted-foreground">lượt</span>
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="py-2 sm:py-0 sm:px-4 flex items-baseline justify-between sm:block">
                    <dt className="text-xs text-muted-foreground font-medium">
                      Tổng bài hoàn thành
                    </dt>
                    <dd className="min-h-5 flex items-center text-sm font-semibold text-foreground tabular-nums sm:mt-0.5">
                      {isPendingTimeline ? (
                        <Skeleton className="h-4 w-16" aria-hidden="true" />
                      ) : (
                        <span className="animate-fade-in">
                          {splineSummary.totalCompleted}{" "}
                          <span className="text-xs font-normal text-muted-foreground">bài</span>
                        </span>
                      )}
                    </dd>
                  </div>

                  <div className="py-2 sm:py-0 sm:pl-4 flex items-baseline justify-between sm:block min-w-0">
                    <dt className="text-xs text-muted-foreground font-medium">Ngày cao điểm</dt>
                    <dd
                      className="min-h-5 flex items-center text-sm font-semibold text-foreground tabular-nums truncate sm:mt-0.5"
                      title={isPendingTimeline ? undefined : splineSummary.peakLabel}
                    >
                      {isPendingTimeline ? (
                        <Skeleton className="h-4 w-28" aria-hidden="true" />
                      ) : splineSummary.peakCount > 0 ? (
                        <span className="truncate animate-fade-in">
                          {splineSummary.peakLabel}{" "}
                          <span className="text-xs font-normal text-muted-foreground">
                            ({splineSummary.peakCount} học viên)
                          </span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground font-normal animate-fade-in">
                          Chưa có dữ liệu
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {/* Tab 2: Sơ đồ Mật độ Khung giờ học tập toàn sàn */}
            {allChartTab === "heatmap" && (
              <InstructorActivityHeatmap
                heatmap={activityTimelineData?.heatmap || []}
                loading={isPendingTimeline}
              />
            )}

            {/* Tab 3: So sánh tỷ lệ hoàn thành & hiệu suất giữa các môn */}
            {allChartTab === "compare" && (
              <InstructorCourseComparisonTab
                courses={enrichedCoursesForComparison}
                compareSortBy={compareSortBy}
                onChangeCompareSortBy={setCompareSortBy}
                onSelectCourse={onSelectCourse}
              />
            )}

            {/* Tab 4: Danh sách toàn bộ chứng chỉ đã cấp */}
            {allChartTab === "certs" && (
              <InstructorCertificatesTab
                mode="all"
                certificates={allCompletedStudentsList}
                totalCount={totalCertificatesAllCourses}
              />
            )}
          </div>
        </div>

        {/* Card 2: Kiểm Soát Nhịp Độ Học Tập Toàn Hệ Thống */}
        <InstructorPacingCohortsCard
          totalStudents={pacingCohortSummary.total || totalStudentsAllCourses}
          aheadCount={pacingCohortSummary.aheadCount}
          aheadPercent={pacingCohortSummary.aheadPercent}
          onTrackCount={pacingCohortSummary.onTrackCount}
          onTrackPercent={pacingCohortSummary.onTrackPercent}
          behindCount={pacingCohortSummary.behindCount}
          behindPercent={pacingCohortSummary.behindPercent}
          onOpenModal={onOpenPacingModal}
          loading={isLoadingAnalytics}
        />
      </div>

      {/* CỘT PHẢI (4/12 - 33%): ACTION CENTER & ĐIỀU HÀNH GIẢNG DẠY */}
      <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
        {/* Box 1: Việc Cần Xử Lý */}
        <InstructorActionTasksCard
          tasks={overviewActionTasks}
          totalPendingCount={totalPendingTasksCount}
          totalGradingCount={totalPendingGradingCount}
          totalQaCount={totalPendingQaCount}
          totalOverdueCount={totalOverdueTasksCount}
          loadingGrading={isLoadingGrading}
          loadingQa={isLoadingQa}
        />

        {/* Box 2: Phản Hồi Sinh Viên */}
        <InstructorRecentReviewsCard
          reviews={overviewReviews}
          avgRating={avgRatingAllCourses || "0.0"}
          loading={isLoadingReviews}
        />
      </div>
    </div>
  );
}
