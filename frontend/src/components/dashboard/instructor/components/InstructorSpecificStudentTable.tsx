"use client";

import React, { useState, useMemo } from "react";
import { Table } from "@/components/ui/Table";
import { Input } from "@/components/ui/Input";
import { Tooltip } from "@/components/ui/Tooltip";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import {
  Zap,
  Clock,
  Search,
  Filter,
  X,
  Lock,
  ShieldAlert,
  Info,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import type { CalculatedWeek, StudentWithPacing } from "../types";
import type { StudentDetailRecord } from "../../InstructorStudentDetailModal";
import { formatLastActiveLabel, isInactiveOver7Days } from "../../student-dossier/dossier_helpers";
import { PACING_CRITERIA_EXPLANATION } from "../utils/pacing";

export interface InstructorSpecificStudentTableProps {
  filteredStudents: StudentWithPacing[];
  rawStudentsWithPacing: StudentWithPacing[];
  coursePacingCounts: {
    all: number;
    ahead: number;
    onTrack: number;
    behind: number;
  };
  studentPacingFilter: "ALL" | "AHEAD" | "ON_TRACK" | "BEHIND";
  onChangeStudentPacingFilter: (filter: "ALL" | "AHEAD" | "ON_TRACK" | "BEHIND") => void;
  studentStatusFilter: "ALL" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE";
  onChangeStudentStatusFilter: (filter: "ALL" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE") => void;
  studentTierFilter?: "ALL" | "PAID" | "AUDIT";
  onChangeStudentTierFilter?: (filter: "ALL" | "PAID" | "AUDIT") => void;
  studentSearchQuery: string;
  onChangeStudentSearchQuery: (query: string) => void;
  selectedDayFilter: { day: string; date: string; timestamp?: string } | null;
  selectedWeekFilter: number | null;
  selectedStudentId?: string | null;
  onClearFilters: () => void;
  calculatedWeeks: CalculatedWeek[];
  totalItemsInActiveCourse: number;
  currentTimeMs: number;
  nudgedSpecificStudentIds?: Set<string>;
  onNudgeStudent?: (student: StudentWithPacing) => void;
  onNudgeAllBehind: () => void;
  onSelectStudentForDetail: (record: StudentDetailRecord) => void;
  loading?: boolean;
}

export function InstructorSpecificStudentTable({
  filteredStudents,
  rawStudentsWithPacing,
  coursePacingCounts,
  studentPacingFilter,
  onChangeStudentPacingFilter,
  studentStatusFilter,
  onChangeStudentStatusFilter,
  studentTierFilter = "ALL",
  onChangeStudentTierFilter,
  studentSearchQuery,
  onChangeStudentSearchQuery,
  selectedDayFilter,
  selectedWeekFilter,
  selectedStudentId,
  onClearFilters,
  calculatedWeeks,
  totalItemsInActiveCourse,
  currentTimeMs,
  nudgedSpecificStudentIds: _nudgedSpecificStudentIds,
  onNudgeStudent: _onNudgeStudent,
  onNudgeAllBehind,
  onSelectStudentForDetail,
  loading = false,
}: InstructorSpecificStudentTableProps) {
  const isWeekFiltered = selectedWeekFilter != null;
  const isDayFiltered = Boolean(selectedDayFilter);
  const isPacingFiltered = studentPacingFilter !== "ALL";
  const isStatusFiltered = studentStatusFilter !== "ALL";
  const isTierFiltered = studentTierFilter !== "ALL";
  const isSearchFiltered = studentSearchQuery.trim() !== "";
  const isStudentFiltered = Boolean(selectedStudentId);

  const [sortBy, setSortBy] = useState<"none" | "progress" | "lastAccessed">("none");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const handleToggleSort = (column: "progress" | "lastAccessed") => {
    if (sortBy !== column) {
      setSortBy(column);
      setSortDir("asc");
    } else if (sortDir === "asc") {
      setSortDir("desc");
    } else {
      setSortBy("none");
    }
  };

  const sortedStudents = useMemo(() => {
    if (sortBy === "none") return filteredStudents;
    const list = [...filteredStudents];
    list.sort((a, b) => {
      if (sortBy === "progress") {
        const diff = a.progressPercent - b.progressPercent;
        return sortDir === "asc" ? diff : -diff;
      }
      const aMs = a.lastAccessedAt ? Date.parse(a.lastAccessedAt) : 0;
      const bMs = b.lastAccessedAt ? Date.parse(b.lastAccessedAt) : 0;
      const safeA = Number.isNaN(aMs) ? 0 : aMs;
      const safeB = Number.isNaN(bMs) ? 0 : bMs;
      const diff = safeA - safeB;
      return sortDir === "asc" ? diff : -diff;
    });
    return list;
  }, [filteredStudents, sortBy, sortDir]);

  const cohortCounts = React.useMemo(() => {
    let paidInProgress = 0;
    let paidCompleted = 0;
    let audit = 0;
    rawStudentsWithPacing.forEach((s) => {
      if (s.enrollmentType === "AUDIT") {
        audit += 1;
      } else if (s.progressPercent >= 100) {
        paidCompleted += 1;
      } else {
        paidInProgress += 1;
      }
    });
    return {
      all: rawStudentsWithPacing.length,
      paidInProgress,
      paidCompleted,
      audit,
    };
  }, [rawStudentsWithPacing]);

  const activeCohort = React.useMemo(() => {
    if (studentTierFilter === "AUDIT") return "AUDIT";
    if (studentTierFilter === "PAID" && studentStatusFilter === "IN_PROGRESS") {
      return "PAID_IN_PROGRESS";
    }
    if (studentTierFilter === "PAID" && studentStatusFilter === "COMPLETED") {
      return "PAID_COMPLETED";
    }
    if (studentTierFilter === "ALL" && studentStatusFilter === "ALL") {
      return "ALL";
    }
    if (studentStatusFilter === "IN_PROGRESS") return "PAID_IN_PROGRESS";
    if (studentStatusFilter === "COMPLETED") return "PAID_COMPLETED";
    return "ALL";
  }, [studentTierFilter, studentStatusFilter]);

  const hasActiveFilter =
    isWeekFiltered ||
    isDayFiltered ||
    isPacingFiltered ||
    isStatusFiltered ||
    isTierFiltered ||
    isSearchFiltered ||
    isStudentFiltered;

  const activeFilterLabel = React.useMemo(() => {
    if (isStudentFiltered) {
      const st = rawStudentsWithPacing.find((s) => s.userId === selectedStudentId);
      return st?.userName || "Học viên";
    }
    if (isSearchFiltered) {
      return `Tìm kiếm "${studentSearchQuery}"`;
    }
    if (activeCohort === "AUDIT") return "Học viên học thử";
    if (activeCohort === "PAID_IN_PROGRESS") return "Chính thức · Đang học";
    if (activeCohort === "PAID_COMPLETED") return "Chính thức · Đã tốt nghiệp";
    if (isTierFiltered) {
      if (studentTierFilter === "PAID") return "Học viên chính thức";
      if (studentTierFilter === "AUDIT") return "Học viên học thử";
    }
    if (isPacingFiltered) {
      if (studentPacingFilter === "AHEAD") return "Học viên vượt tiến độ";
      if (studentPacingFilter === "ON_TRACK") return "Học viên đúng tiến độ";
      if (studentPacingFilter === "BEHIND") return "Học viên cần hỗ trợ";
    }
    if (isStatusFiltered) {
      if (studentStatusFilter === "IN_PROGRESS") return "Học viên đang học";
      if (studentStatusFilter === "COMPLETED") return "Học viên đã tốt nghiệp";
      if (studentStatusFilter === "OVERDUE") return "Học viên quá hạn";
    }
    if (isDayFiltered && selectedDayFilter) {
      return selectedDayFilter.date && selectedDayFilter.date !== selectedDayFilter.day
        ? `Ngày ${selectedDayFilter.day} (${selectedDayFilter.date})`
        : `Ngày ${selectedDayFilter.day}`;
    }
    if (isWeekFiltered) {
      return `Tuần học thứ ${selectedWeekFilter}`;
    }
    return "";
  }, [
    isStudentFiltered,
    selectedStudentId,
    rawStudentsWithPacing,
    isSearchFiltered,
    studentSearchQuery,
    activeCohort,
    isTierFiltered,
    studentTierFilter,
    isPacingFiltered,
    studentPacingFilter,
    isStatusFiltered,
    studentStatusFilter,
    isDayFiltered,
    selectedDayFilter,
    isWeekFiltered,
    selectedWeekFilter,
  ]);

  const aheadPct =
    coursePacingCounts.all > 0
      ? Math.round((coursePacingCounts.ahead / coursePacingCounts.all) * 100)
      : 0;
  const onTrackPct =
    coursePacingCounts.all > 0
      ? Math.round((coursePacingCounts.onTrack / coursePacingCounts.all) * 100)
      : 0;
  const behindPct =
    coursePacingCounts.all > 0
      ? Math.round((coursePacingCounts.behind / coursePacingCounts.all) * 100)
      : 0;

  return (
    <section className="rounded-2xl bg-card border border-border/80 overflow-hidden">
      {/* Header & Cohort Filter Strip */}
      <div className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center flex-wrap gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              Danh sách học viên &amp; nhịp độ học tập
            </h2>
            {loading ? (
              <Skeleton className="h-4 w-24" aria-hidden="true" />
            ) : (
              <span className="text-xs text-muted-foreground tabular-nums animate-fade-in">
                · {filteredStudents.length}/{rawStudentsWithPacing.length} học viên
              </span>
            )}
            <Tooltip
              side="bottom"
              content={
                <div className="max-w-xs space-y-1.5 py-0.5 text-xs leading-relaxed">
                  <p className="font-semibold">Tiêu chí phân loại nhịp độ</p>
                  <p>
                    <strong>Vượt tiến độ:</strong> {PACING_CRITERIA_EXPLANATION.ahead}
                  </p>
                  <p>
                    <strong>Đúng tiến độ:</strong> {PACING_CRITERIA_EXPLANATION.onTrack}
                  </p>
                  <p>
                    <strong>Cần hỗ trợ:</strong> {PACING_CRITERIA_EXPLANATION.behind}
                  </p>
                </div>
              }
            >
              <ButtonPrimitive
                type="button"
                aria-label="Xem tiêu chí phân loại nhịp độ học tập"
                className="inline-flex items-center justify-center size-6 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Info className="size-3.5" aria-hidden="true" />
              </ButtonPrimitive>
            </Tooltip>
          </div>

          {coursePacingCounts.behind > 0 && (
            <Button
              type="button"
              variant="outlined"
              size="sm"
              onClick={onNudgeAllBehind}
              className="gap-1.5 shrink-0 h-8 self-start sm:self-auto"
            >
              <Zap className="size-3.5" aria-hidden="true" />
              <span>Nhắc nhở {coursePacingCounts.behind} học viên cần hỗ trợ</span>
            </Button>
          )}
        </div>

        {/* 3 Phân nhóm nhịp độ phẳng chia hairline (đồng bộ với InstructorPacingCohortsCard) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-border/70 divide-y sm:divide-y-0 sm:divide-x divide-border/70 overflow-hidden bg-surface-container-low/40">
          <ButtonPrimitive
            type="button"
            aria-pressed={studentPacingFilter === "AHEAD"}
            onClick={() =>
              onChangeStudentPacingFilter(studentPacingFilter === "AHEAD" ? "ALL" : "AHEAD")
            }
            className={cn(
              "p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              studentPacingFilter === "AHEAD" ? "bg-success/8" : "hover:bg-muted/50",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <span className="size-2 rounded-full bg-success shrink-0" aria-hidden="true" />
                Vượt tiến độ
              </span>
              {loading ? (
                <Skeleton className="h-4 w-8" aria-hidden="true" />
              ) : (
                <span className="text-xs font-medium text-success tabular-nums animate-fade-in">
                  {aheadPct}%
                </span>
              )}
            </div>
            <div className="min-h-7 flex items-baseline gap-1.5 tabular-nums">
              {loading ? (
                <Skeleton className="h-6 w-24" aria-hidden="true" />
              ) : (
                <>
                  <span className="text-lg font-bold text-foreground animate-fade-in">
                    {coursePacingCounts.ahead}
                  </span>
                  <span className="text-xs text-muted-foreground animate-fade-in">
                    học viên · hoàn thành nhanh
                  </span>
                </>
              )}
            </div>
          </ButtonPrimitive>

          <ButtonPrimitive
            type="button"
            aria-pressed={studentPacingFilter === "ON_TRACK"}
            onClick={() =>
              onChangeStudentPacingFilter(studentPacingFilter === "ON_TRACK" ? "ALL" : "ON_TRACK")
            }
            className={cn(
              "p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              studentPacingFilter === "ON_TRACK" ? "bg-primary/8" : "hover:bg-muted/50",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <span className="size-2 rounded-full bg-primary shrink-0" aria-hidden="true" />
                Đúng tiến độ
              </span>
              {loading ? (
                <Skeleton className="h-4 w-8" aria-hidden="true" />
              ) : (
                <span className="text-xs font-medium text-primary tabular-nums animate-fade-in">
                  {onTrackPct}%
                </span>
              )}
            </div>
            <div className="min-h-7 flex items-baseline gap-1.5 tabular-nums">
              {loading ? (
                <Skeleton className="h-6 w-24" aria-hidden="true" />
              ) : (
                <>
                  <span className="text-lg font-bold text-foreground animate-fade-in">
                    {coursePacingCounts.onTrack}
                  </span>
                  <span className="text-xs text-muted-foreground animate-fade-in">
                    học viên · bám sát tuần học
                  </span>
                </>
              )}
            </div>
          </ButtonPrimitive>

          <ButtonPrimitive
            type="button"
            aria-pressed={studentPacingFilter === "BEHIND"}
            onClick={() =>
              onChangeStudentPacingFilter(studentPacingFilter === "BEHIND" ? "ALL" : "BEHIND")
            }
            className={cn(
              "p-3.5 text-left transition-colors cursor-pointer flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              studentPacingFilter === "BEHIND" ? "bg-warning/10" : "hover:bg-muted/50",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <span
                  className={cn(
                    "size-2 rounded-full shrink-0",
                    !loading && coursePacingCounts.behind > 0
                      ? "bg-warning"
                      : "bg-muted-foreground/40",
                  )}
                  aria-hidden="true"
                />
                Cần hỗ trợ
              </span>
              {loading ? (
                <Skeleton className="h-4 w-8" aria-hidden="true" />
              ) : (
                <span
                  className={cn(
                    "text-xs font-medium tabular-nums animate-fade-in",
                    coursePacingCounts.behind > 0 ? "text-warning-text" : "text-muted-foreground",
                  )}
                >
                  {behindPct}%
                </span>
              )}
            </div>
            <div className="min-h-7 flex items-baseline gap-1.5 tabular-nums">
              {loading ? (
                <Skeleton className="h-6 w-24" aria-hidden="true" />
              ) : (
                <>
                  <span className="text-lg font-bold text-foreground animate-fade-in">
                    {coursePacingCounts.behind}
                  </span>
                  <span className="text-xs text-muted-foreground truncate animate-fade-in">
                    {coursePacingCounts.behind > 0
                      ? "học viên · chậm hoặc nợ bài"
                      : "học viên · chưa ghi nhận"}
                  </span>
                </>
              )}
            </div>
          </ButtonPrimitive>
        </div>

        {/* Thanh Filter Chips (Trái) + Tìm kiếm (Phải) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
            <Chip
              variant="filter"
              selected={activeCohort === "ALL"}
              onClick={() => {
                onChangeStudentTierFilter?.("ALL");
                onChangeStudentStatusFilter("ALL");
              }}
              className="shrink-0"
            >
              {loading ? "Tất cả" : `Tất cả (${cohortCounts.all})`}
            </Chip>
            <Chip
              variant="filter"
              selected={activeCohort === "PAID_IN_PROGRESS"}
              onClick={() => {
                onChangeStudentTierFilter?.("PAID");
                onChangeStudentStatusFilter("IN_PROGRESS");
              }}
              className="shrink-0"
            >
              {loading
                ? "Chính thức · Đang học"
                : `Chính thức · Đang học (${cohortCounts.paidInProgress})`}
            </Chip>
            <Chip
              variant="filter"
              selected={activeCohort === "PAID_COMPLETED"}
              onClick={() => {
                onChangeStudentTierFilter?.("PAID");
                onChangeStudentStatusFilter("COMPLETED");
              }}
              className="shrink-0"
            >
              {loading ? "Đã tốt nghiệp" : `Đã tốt nghiệp (${cohortCounts.paidCompleted})`}
            </Chip>
            <Chip
              variant="filter"
              selected={activeCohort === "AUDIT"}
              onClick={() => {
                onChangeStudentTierFilter?.("AUDIT");
                onChangeStudentStatusFilter("ALL");
              }}
              className="shrink-0"
            >
              {loading ? "Học thử" : `Học thử (${cohortCounts.audit})`}
            </Chip>
          </div>

          <div className="w-full lg:flex-1 lg:min-w-44 lg:max-w-64">
            <Input
              type="search"
              placeholder="Tìm tên hoặc email…"
              aria-label="Tìm học viên theo tên hoặc email"
              value={studentSearchQuery}
              onChange={(e) => onChangeStudentSearchQuery(e.target.value)}
              startAdornment={
                <Search className="size-4 text-muted-foreground" aria-hidden="true" />
              }
            />
          </div>
        </div>
      </div>

      {/* Dải trạng thái bộ lọc đang kích hoạt */}
      {hasActiveFilter && (
        <div className="px-5 py-2 border-t border-border/70 bg-surface-container-low/60 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-muted-foreground min-w-0 truncate">
            <Filter className="size-3.5 text-primary shrink-0" aria-hidden="true" />
            <span>
              Đang lọc:{" "}
              <strong className="text-foreground font-semibold">{activeFilterLabel}</strong>
            </span>
          </span>
          <Button
            type="button"
            variant="text"
            size="xs"
            onClick={onClearFilters}
            className="gap-1 shrink-0"
          >
            <X className="size-3.5" aria-hidden="true" />
            <span>Xóa lọc</span>
          </Button>
        </div>
      )}

      {/* Bảng danh sách học viên phẳng liền khối */}
      <div className="border-t border-border/70 overflow-x-auto min-h-85 max-h-96 overflow-y-auto overscroll-contain">
        <Table className="table-fixed min-w-180 w-full">
          <Table.Header className="sticky top-0 z-10 bg-surface-container-low/95 backdrop-blur-xs">
            <Table.Row className="text-xs text-muted-foreground border-b border-border/70">
              <Table.Head className="w-[28%] min-w-47.5">Học viên &amp; Gói</Table.Head>
              <Table.Head
                className="w-[20%] min-w-32.5"
                aria-sort={
                  sortBy === "progress" ? (sortDir === "asc" ? "ascending" : "descending") : "none"
                }
              >
                <ButtonPrimitive
                  type="button"
                  onClick={() => handleToggleSort("progress")}
                  className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer font-semibold rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Tiến độ khóa học</span>
                  {sortBy === "progress" ? (
                    sortDir === "asc" ? (
                      <ArrowUp className="size-3 text-primary" aria-hidden="true" />
                    ) : (
                      <ArrowDown className="size-3 text-primary" aria-hidden="true" />
                    )
                  ) : (
                    <ArrowUpDown className="size-3 opacity-50" aria-hidden="true" />
                  )}
                </ButtonPrimitive>
              </Table.Head>
              <Table.Head className="w-[22%] min-w-35">Nhịp độ &amp; Điểm TB</Table.Head>
              <Table.Head
                className="w-[30%] min-w-50"
                aria-sort={
                  sortBy === "lastAccessed"
                    ? sortDir === "asc"
                      ? "ascending"
                      : "descending"
                    : "none"
                }
              >
                <ButtonPrimitive
                  type="button"
                  onClick={() => handleToggleSort("lastAccessed")}
                  className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer font-semibold rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Bài học &amp; Lần học gần nhất</span>
                  {sortBy === "lastAccessed" ? (
                    sortDir === "asc" ? (
                      <ArrowUp className="size-3 text-primary" aria-hidden="true" />
                    ) : (
                      <ArrowDown className="size-3 text-primary" aria-hidden="true" />
                    )
                  ) : (
                    <ArrowUpDown className="size-3 opacity-50" aria-hidden="true" />
                  )}
                </ButtonPrimitive>
              </Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {loading ? (
              [0, 1, 2, 3].map((idx) => (
                <Table.Row key={`student-skeleton-${idx}`}>
                  <Table.Cell>
                    <div className="flex items-center gap-3 py-1">
                      <Skeleton shape="full" className="size-8 shrink-0" aria-hidden="true" />
                      <div className="space-y-1.5 flex-1">
                        <Skeleton className="h-3.5 w-32" aria-hidden="true" />
                        <Skeleton className="h-3 w-44" aria-hidden="true" />
                      </div>
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <Skeleton className="h-4 w-24" aria-hidden="true" />
                  </Table.Cell>
                  <Table.Cell>
                    <Skeleton className="h-4 w-28" aria-hidden="true" />
                  </Table.Cell>
                  <Table.Cell>
                    <Skeleton className="h-4 w-20 ml-auto" aria-hidden="true" />
                  </Table.Cell>
                </Table.Row>
              ))
            ) : sortedStudents.length === 0 ? (
              <Table.Row>
                <Table.Cell colSpan={4} className="py-10">
                  <EmptyState
                    size="sm"
                    icon={<Search className="size-5 text-muted-foreground" aria-hidden="true" />}
                    title="Không tìm thấy học viên phù hợp"
                    description="Không có học viên nào khớp với bộ lọc hoặc từ khóa hiện tại."
                  />
                </Table.Cell>
              </Table.Row>
            ) : (
              sortedStudents.map((st) => {
                const isDone = st.progressPercent >= 100;
                const isAudit = st.enrollmentType === "AUDIT";
                const lastActiveLabel = formatLastActiveLabel(st.lastAccessedAt, currentTimeMs);
                const isInactive = isInactiveOver7Days(st.lastAccessedAt, currentTimeMs);

                const studentWeekNum =
                  st.progressPercent >= 100
                    ? calculatedWeeks.length || 1
                    : Math.min(
                        calculatedWeeks.length || 1,
                        Math.floor((st.progressPercent / 100) * (calculatedWeeks.length || 1)) + 1,
                      );
                const currentWeekTitle =
                  calculatedWeeks.find((w) => w.weekNumber === studentWeekNum)?.title ||
                  `Tuần ${studentWeekNum}`;

                const studentDetailRecord: StudentDetailRecord = {
                  userId: st.userId,
                  userName: st.userName,
                  userEmail: st.userEmail,
                  progressPercent: st.progressPercent,
                  pace: st.pace,
                  enrolledAt: st.enrolledAt,
                  enrollmentType: st.enrollmentType,
                  totalTimeSpentSeconds: st.totalTimeSpentSeconds,
                  currentWeekNumber: studentWeekNum,
                  currentWeekTitle,
                  currentLessonTitle: st.lastAccessedItemTitle || undefined,
                  quizScore:
                    st.quizAttemptsCount && st.quizAttemptsCount > 0
                      ? Number(st.averageQuizScore.toFixed(1))
                      : undefined,
                  quizAttemptsCount: st.quizAttemptsCount,
                  isInCooldown: st.isInCooldown,
                  cooldownUntil: st.cooldownUntil,
                  peerReviewDutyStatus: st.peerReviewDutyStatus,
                  isPeerReviewOverdue: st.isPeerReviewOverdue,
                  lastActiveTime: lastActiveLabel,
                  isInactive,
                  isCompleted: isDone,
                  completedItemsCount:
                    st.totalCourseItems > 0
                      ? st.completedItemsCount
                      : totalItemsInActiveCourse > 0
                        ? Math.round((st.progressPercent / 100) * totalItemsInActiveCourse)
                        : 0,
                  totalCourseItems:
                    st.totalCourseItems > 0 ? st.totalCourseItems : totalItemsInActiveCourse,
                  dailyActivities: st.dailyActivities,
                  currentStreak: st.currentStreak,
                  longestStreak: st.longestStreak,
                };

                return (
                  <Table.Row
                    key={st.userId}
                    onClick={() => onSelectStudentForDetail(studentDetailRecord)}
                    className="text-xs hover:bg-primary/5 cursor-pointer transition-colors"
                  >
                    <Table.Cell className="w-[28%] min-w-45">
                      <div className="space-y-1 min-w-0">
                        <div
                          className="font-semibold text-foreground text-xs leading-tight truncate"
                          title={st.userName}
                        >
                          {st.userName}
                        </div>
                        <Badge variant={isAudit ? "muted" : "secondary"} size="sm">
                          {isAudit ? "Học thử" : "Chính thức"}
                        </Badge>
                      </div>
                    </Table.Cell>

                    <Table.Cell className="w-[20%] min-w-32.5">
                      <div className="space-y-1.5 max-w-35">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="font-semibold text-foreground">
                            {st.progressPercent}%
                          </span>
                          <span className="text-muted-foreground">
                            {(studentDetailRecord.totalCourseItems ?? 0) > 0
                              ? `${studentDetailRecord.completedItemsCount ?? 0}/${studentDetailRecord.totalCourseItems} bài`
                              : `${st.progressPercent}%`}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full overflow-hidden bg-muted">
                          {st.progressPercent > 0 && (
                            <div
                              style={{ width: `${Math.min(100, st.progressPercent)}%` }}
                              className={cn(
                                "h-full rounded-full min-w-0",
                                isDone || st.pace === "AHEAD"
                                  ? "bg-success"
                                  : st.pace === "ON_TRACK"
                                    ? "bg-primary"
                                    : "bg-warning",
                              )}
                            />
                          )}
                        </div>
                      </div>
                    </Table.Cell>

                    <Table.Cell className="w-[22%] min-w-35">
                      <div className="space-y-1">
                        {isDone ? (
                          <Badge variant="success" size="sm">
                            Đã tốt nghiệp
                          </Badge>
                        ) : st.pace === "AHEAD" ? (
                          <Badge variant="success" size="sm">
                            Vượt tiến độ
                          </Badge>
                        ) : st.pace === "ON_TRACK" ? (
                          <Badge variant="secondary" size="sm">
                            Đúng tiến độ
                          </Badge>
                        ) : (
                          <div className="space-y-0.5">
                            <Badge variant="warning" size="sm">
                              Cần hỗ trợ
                            </Badge>
                            {st.paceDesc && (
                              <div className="text-xs text-muted-foreground leading-snug">
                                {st.paceDesc}
                              </div>
                            )}
                          </div>
                        )}

                        {st.quizAttemptsCount && st.quizAttemptsCount > 0 ? (
                          <div className="text-xs tabular-nums text-muted-foreground">
                            Điểm TB:{" "}
                            <strong className="text-foreground font-semibold">
                              {st.averageQuizScore.toFixed(1)}/10
                            </strong>
                          </div>
                        ) : null}

                        {st.isInCooldown && (
                          <div
                            className="inline-flex items-center gap-1 text-xs font-medium text-warning-text"
                            title="Đã vượt số lượt làm bài kiểm tra, đang trong thời gian chờ mở lại"
                          >
                            <Lock className="size-3 shrink-0" aria-hidden="true" />
                            <span>Tạm khóa kiểm tra</span>
                          </div>
                        )}

                        {st.peerReviewDutyStatus === "PENDING" &&
                          (st.isPeerReviewOverdue ? (
                            <div
                              className="inline-flex items-center gap-1 text-xs font-medium text-warning-text"
                              title="Đã quá hạn thời gian chấm chéo theo quy định của giảng viên"
                            >
                              <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />
                              <span>Quá hạn chấm chéo</span>
                            </div>
                          ) : (
                            <div
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground"
                              title="Đang trong hạn thời gian chấm chéo bài tập cùng lớp"
                            >
                              <Clock className="size-3 shrink-0" aria-hidden="true" />
                              <span>Đang trong hạn chấm</span>
                            </div>
                          ))}
                      </div>
                    </Table.Cell>

                    <Table.Cell className="w-[30%] min-w-50">
                      <div className="space-y-1">
                        <div
                          className="text-xs font-medium text-foreground line-clamp-2 leading-relaxed"
                          title={st.lastAccessedItemTitle || currentWeekTitle}
                        >
                          {st.lastAccessedItemTitle || currentWeekTitle}
                        </div>

                        <div className="text-xs tabular-nums text-muted-foreground flex items-center gap-1.5 whitespace-nowrap">
                          <Clock className="size-3 shrink-0" aria-hidden="true" />
                          <span>{lastActiveLabel}</span>
                        </div>
                      </div>
                    </Table.Cell>
                  </Table.Row>
                );
              })
            )}
          </Table.Body>
        </Table>
      </div>
    </section>
  );
}
