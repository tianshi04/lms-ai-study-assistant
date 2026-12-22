"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useReactTable, getCoreRowModel, flexRender, type ColumnDef } from "@tanstack/react-table";
import { cn } from "@/lib/utils";
import {
  Search,
  Download,
  GraduationCap,
  CheckCircle2,
  Clock,
  Award,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  UserCheck,
  ShieldCheck,
  Users,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  X,
  TrendingUp,
} from "lucide-react";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Progress } from "@/components/ui/Progress";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table } from "@/components/ui/Table";
import { Tooltip } from "@/components/ui/Tooltip";
import { Menu } from "@/components/ui/Menu";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useToast } from "@/components/ui/Toast";
import type { StudentDetailRecord } from "@/components/dashboard/InstructorStudentDetailModal";

const InstructorStudentDetailModal = dynamic(
  () =>
    import("@/components/dashboard/InstructorStudentDetailModal").then(
      (m) => m.InstructorStudentDetailModal,
    ),
  { ssr: false },
);
import {
  fetchAllCourseGradebookData,
  useCourseGradebookQuery,
  useSendStudentReminderMutation,
} from "@/lib/query_hooks";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";
import { setStudioActiveContext } from "@/lib/studio_ai_context_store";
import {
  GradebookCellStatus,
  type GradebookStudentRow,
  type GradebookColumn as ProtoGradebookColumn,
  type GradebookCell,
} from "@/gen/catalog/v1/catalog_pb";
import { downloadGradebookCsv } from "./gradebook_csv";

interface CourseGradebookClientProps {
  courseId: string;
}

type SortByOption = "enrolled_at" | "full_name" | "final_grade";
type SortOrderOption = "asc" | "desc";

const PAGE_SIZE = 50;

const ITEM_TYPE_LABELS: Record<string, string> = {
  QUIZ: "Trắc nghiệm",
  GRADED_QUIZ: "Trắc nghiệm",
  PRACTICE_QUIZ: "Ôn tập",
  ASSIGNMENT: "Bài tập",
  AUTO_GRADED_LAB: "Thực hành Lab",
  CODING_LAB: "Thực hành Lab",
  PEER_ASSIGNMENT: "Chấm chéo",
  PEER_REVIEW: "Chấm chéo",
};

function toStudentDetailRecord(
  student: GradebookStudentRow,
  courseId: string,
  courseTitle: string,
): StudentDetailRecord {
  return {
    userId: student.userId,
    userName: student.fullName || "Học viên",
    userEmail: student.email,
    progressPercent: student.isCourseCompleted ? 100 : Math.round(student.finalWeightedGrade),
    pace: student.isCourseCompleted
      ? "AHEAD"
      : student.enrollmentStatus === "IN_PROGRESS"
        ? "ON_TRACK"
        : "BEHIND",
    isCompleted: student.isCourseCompleted,
    courseId,
    courseTitle,
  };
}

export function CourseGradebookClient({ courseId }: CourseGradebookClientProps) {
  const isMobile = useIsMobile();
  const searchParams = useSearchParams();
  const toast = useToast();

  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("search") ?? "");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(
    () => searchParams.get("search") ?? "",
  );
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState<SortByOption>("enrolled_at");
  const [sortOrder, setSortOrder] = useState<SortOrderOption>("desc");
  const [pageIndex, setPageIndex] = useState(0);
  const [isExporting, setIsExporting] = useState(false);

  const [selectedStudent, setSelectedStudent] = useState<StudentDetailRecord | null>(null);
  const [nudgedStudentIds, setNudgedStudentIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const pageToken = pageIndex > 0 ? String(pageIndex * PAGE_SIZE) : "";
  const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== "ALL";

  const { data, isLoading, isError, error, refetch } = useCourseGradebookQuery({
    courseId,
    searchQuery: debouncedSearchQuery,
    statusFilter: statusFilter === "ALL" ? "" : statusFilter,
    pageSize: PAGE_SIZE,
    pageToken,
    sortBy,
    sortOrder,
  });

  const reminderMutation = useSendStudentReminderMutation();

  const courseTitle = data?.courseTitle || `Khóa học #${courseId}`;
  const columnsData: ProtoGradebookColumn[] = useMemo(() => data?.columns ?? [], [data?.columns]);
  const rowsData: GradebookStudentRow[] = useMemo(() => data?.rows ?? [], [data?.rows]);
  const totalFilteredStudents = data?.totalStudents ?? rowsData.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredStudents / PAGE_SIZE));

  const summary = data?.summary;
  const totalEnrolled = summary?.totalEnrolled ?? rowsData.length;
  const completedCount =
    summary?.completedCount ?? rowsData.filter((r) => r.isCourseCompleted).length;
  const completionRate =
    summary?.completionRate ??
    (totalEnrolled > 0 ? Number(((completedCount / totalEnrolled) * 100).toFixed(1)) : 0);
  const classAverageGrade = summary?.classAverageGrade ?? 0;

  const studentRecords = useMemo(
    () => rowsData.map((row) => toStudentDetailRecord(row, courseId, courseTitle)),
    [rowsData, courseId, courseTitle],
  );

  // Pre-index cells by (userId -> itemId -> GradebookCell) for O(1) cell rendering
  const cellsMapByUserId = useMemo(() => {
    const byUser = new Map<string, Map<string, GradebookCell>>();
    for (const row of rowsData) {
      const cellMap = new Map<string, GradebookCell>();
      for (const cell of row.cells) {
        cellMap.set(cell.itemId, cell);
      }
      byUser.set(row.userId, cellMap);
    }
    return byUser;
  }, [rowsData]);

  const handleSortToggle = useCallback(
    (columnKey: SortByOption) => {
      setPageIndex(0);
      if (sortBy === columnKey) {
        setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
      } else {
        setSortBy(columnKey);
        setSortOrder(columnKey === "full_name" ? "asc" : "desc");
      }
    },
    [sortBy],
  );

  const handleResetFilters = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
    setStatusFilter("ALL");
    setPageIndex(0);
  };

  useEffect(() => {
    if (!data) {
      setStudioActiveContext(null);
      return;
    }
    setStudioActiveContext({
      pageType: "studio_gradebook",
      courseId,
      courseTitle,
      totalEnrolled,
      completedCount,
      completionRate,
      classAverageGrade,
      columnTitles: columnsData.map((col) => col.itemTitle),
      activeStatusFilter: statusFilter,
      activeSearchQuery: searchQuery,
      inProgressStudents: rowsData
        .filter((r) => !r.isCourseCompleted)
        .slice(0, 10)
        .map((r) => ({
          userId: r.userId,
          fullName: r.fullName || r.email || "Học viên",
          finalWeightedGrade: Math.round(r.finalWeightedGrade),
        })),
    });
    return () => setStudioActiveContext(null);
  }, [
    data,
    courseId,
    courseTitle,
    totalEnrolled,
    completedCount,
    completionRate,
    classAverageGrade,
    columnsData,
    rowsData,
    statusFilter,
    searchQuery,
  ]);

  usePageAction({
    id: "search-gradebook-students",
    label: "Tìm kiếm học viên trong bảng điểm theo tên hoặc email",
    policy: "auto",
    paramsHint: "Tên hoặc email học viên (để trống để xóa tìm kiếm)",
    run: (value) => {
      const q = (value ?? "").trim();
      setSearchQuery(q);
      setDebouncedSearchQuery(q);
      setPageIndex(0);
      return q ? `Đã lọc bảng điểm theo từ khóa "${q}".` : "Đã xóa từ khóa tìm kiếm bảng điểm.";
    },
  });

  usePageAction({
    id: "filter-gradebook-status",
    label: "Lọc bảng điểm theo trạng thái học viên",
    policy: "auto",
    paramsHint: "ALL | IN_PROGRESS | COMPLETED",
    run: (value) => {
      const raw = (value ?? "").trim().toUpperCase();
      if (raw === "COMPLETED" || raw.includes("HOÀN THÀNH")) {
        setStatusFilter("COMPLETED");
        setPageIndex(0);
        return "Đã lọc nhóm học viên đã hoàn thành khóa học.";
      }
      if (raw === "IN_PROGRESS" || raw.includes("ĐANG HỌC")) {
        setStatusFilter("IN_PROGRESS");
        setPageIndex(0);
        return "Đã lọc nhóm học viên đang học.";
      }
      setStatusFilter("ALL");
      setPageIndex(0);
      return "Đã hiển thị tất cả học viên trong bảng điểm.";
    },
  });

  usePageAction({
    id: "sort-gradebook",
    label: "Sắp xếp bảng điểm theo tiêu chí",
    policy: "auto",
    paramsHint: "enrolled_at | full_name | final_grade",
    run: (value) => {
      const normalized = (value ?? "").trim().toLowerCase();
      if (normalized === "full_name" || normalized.includes("tên")) {
        handleSortToggle("full_name");
        return "Đã sắp xếp bảng điểm theo họ tên học viên.";
      }
      if (normalized === "final_grade" || normalized.includes("điểm")) {
        handleSortToggle("final_grade");
        return "Đã sắp xếp bảng điểm theo điểm tổng kết.";
      }
      handleSortToggle("enrolled_at");
      return "Đã sắp xếp bảng điểm theo ngày ghi danh.";
    },
  });

  usePageAction({
    id: "reset-gradebook-filters",
    label: "Xóa toàn bộ bộ lọc bảng điểm",
    policy: "auto",
    run: () => {
      handleResetFilters();
      return "Đã xóa toàn bộ bộ lọc bảng điểm.";
    },
  });

  usePageAction({
    id: "export-gradebook-csv",
    label: "Xuất bảng điểm hiện tại ra file CSV",
    policy: "auto",
    enabled: totalEnrolled > 0 && !isExporting,
    run: async (value) => {
      const mode = (value ?? "").trim().toUpperCase() === "FILTERED" ? "FILTERED" : "ALL";
      await handleExportCSV(mode);
      return `Đã kích hoạt xuất bảng điểm CSV (${mode === "FILTERED" ? "theo bộ lọc" : "toàn bộ lớp"}).`;
    },
  });

  usePageAction({
    id: "send-gradebook-reminders",
    label: "Gửi thông báo nhắc nhở học tập tới các học viên đã chọn",
    policy: "confirm",
    risk: "external",
    paramsHint:
      "items: [{ id: userId, title: fullName, subtitle: 'Điểm hiện tại' }] lấy từ studioContext.inProgressStudents; fields: [{ key: 'title', label: 'Tiêu đề nhắc nhở' }, { key: 'content', label: 'Nội dung lời nhắn' }]",
    enabled: rowsData.some((r) => !r.isCourseCompleted),
    run: async (value) => {
      const parsed = parsePageActionPayload(value);
      const targetIds = parsed.selectedIds;
      if (targetIds.length === 0) {
        return "Chưa có học viên nào được chọn để gửi nhắc nhở.";
      }
      const reminderTitle =
        (parsed.fields.title ?? "").trim() || `Nhắc nhở hoàn thành khóa học ${courseTitle}`;
      const reminderContent =
        (parsed.fields.content ?? "").trim() ||
        `Chào bạn, hãy tiếp tục hoàn thành các bài học còn lại của khóa "${courseTitle}" đúng tiến độ nhé!`;
      await reminderMutation.mutateAsync({
        courseId,
        studentIds: targetIds,
        title: reminderTitle,
        content: reminderContent,
      });
      setNudgedStudentIds((prev) => {
        const next = new Set(prev);
        for (const id of targetIds) next.add(id);
        return next;
      });
      return `Đã gửi nhắc nhở học tập tới ${targetIds.length} học viên đã chọn.`;
    },
  });

  const handleExportCSV = async (mode: "ALL" | "FILTERED") => {
    if (isExporting || totalEnrolled === 0) return;
    setIsExporting(true);
    try {
      const fullData = await fetchAllCourseGradebookData({
        courseId,
        searchQuery: mode === "FILTERED" ? searchQuery : "",
        statusFilter: mode === "FILTERED" && statusFilter !== "ALL" ? statusFilter : "",
        sortBy,
        sortOrder,
      });

      if (!fullData || fullData.rows.length === 0) {
        toast.warning("Không có dữ liệu học viên để xuất file CSV.");
        return;
      }

      downloadGradebookCsv({
        courseTitle: fullData.courseTitle || courseTitle,
        courseId,
        columns: fullData.columns,
        rows: fullData.rows,
        filtered: mode === "FILTERED",
      });
      toast.success(
        `Đã xuất bảng điểm (${fullData.rows.length} học viên) định dạng CSV cho Excel.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Không thể xuất file CSV.";
      toast.error(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendReminder = (studentId: string, customMessage: string) => {
    reminderMutation.mutate(
      {
        courseId,
        studentIds: [studentId],
        title: `Nhắc nhở học tập: ${courseTitle}`,
        content: customMessage,
      },
      {
        onSuccess: () => {
          setNudgedStudentIds((prev) => new Set(prev).add(studentId));
          toast.success("Đã gửi lời nhắc học tập tới học viên.");
        },
        onError: (err) => {
          toast.error(err.message || "Không thể gửi nhắc nhở.");
        },
      },
    );
  };

  // Dynamic TanStack Table Column Definitions
  const tableColumns = useMemo<ColumnDef<GradebookStudentRow>[]>(() => {
    const renderSortIcon = (key: SortByOption) => {
      if (sortBy !== key) {
        return <ArrowUpDown className="size-3.5 text-muted-foreground/70" aria-hidden="true" />;
      }
      return sortOrder === "asc" ? (
        <ArrowUp className="size-3.5 text-primary" aria-hidden="true" />
      ) : (
        <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />
      );
    };

    const cols: ColumnDef<GradebookStudentRow>[] = [
      {
        id: "student",
        header: () => (
          <ButtonPrimitive
            type="button"
            onClick={() => handleSortToggle("full_name")}
            className="inline-flex items-center gap-1.5 font-bold text-foreground hover:text-primary transition-colors cursor-pointer"
          >
            <Users className="size-4 text-primary" aria-hidden="true" />
            <span>Học viên</span>
            {renderSortIcon("full_name")}
          </ButtonPrimitive>
        ),
        cell: ({ row }) => {
          const student = row.original;
          return (
            <ButtonPrimitive
              type="button"
              onClick={() =>
                setSelectedStudent(toStudentDetailRecord(student, courseId, courseTitle))
              }
              className="group/student flex items-center gap-3 min-w-52 max-w-64 text-left rounded-xl p-1 -m-1 hover:bg-muted/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Avatar name={student.fullName || student.email} src={student.avatarUrl} size="md" />
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-foreground text-sm truncate group-hover/student:text-primary transition-colors">
                  {student.fullName || "Học viên"}
                </span>
                <span className="text-xs text-muted-foreground truncate">{student.email}</span>
                <div className="mt-1">
                  {student.isCourseCompleted ? (
                    <Badge variant="success" size="sm" className="gap-1">
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      Đã tốt nghiệp
                    </Badge>
                  ) : student.enrollmentStatus === "IN_PROGRESS" ? (
                    <Badge variant="warning" size="sm" className="gap-1">
                      <Clock className="size-3" aria-hidden="true" />
                      Đang học
                    </Badge>
                  ) : (
                    <Badge variant="secondary" size="sm">
                      Chưa bắt đầu
                    </Badge>
                  )}
                </div>
              </div>
            </ButtonPrimitive>
          );
        },
      },
      {
        id: "finalGrade",
        header: () => (
          <ButtonPrimitive
            type="button"
            onClick={() => handleSortToggle("final_grade")}
            className="inline-flex items-center gap-1.5 font-bold text-foreground hover:text-primary transition-colors whitespace-nowrap cursor-pointer"
          >
            <Award className="size-4 text-warning-text" aria-hidden="true" />
            <span>Điểm tổng kết</span>
            {renderSortIcon("final_grade")}
          </ButtonPrimitive>
        ),
        cell: ({ row }) => {
          const student = row.original;
          const grade = student.finalWeightedGrade;
          const totalItems = student.totalGradedItems || columnsData.length;
          const passedItems = student.passedItemsCount;
          const allPassed =
            student.isCourseCompleted || (totalItems > 0 && passedItems >= totalItems);

          return (
            <div className="min-w-36 space-y-1">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "text-base font-extrabold tabular-nums",
                    allPassed
                      ? "text-success"
                      : grade > 0
                        ? "text-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  {grade.toFixed(1)}%
                </span>
                {totalItems > 0 && (
                  <span className="text-xs font-medium text-muted-foreground whitespace-nowrap tabular-nums">
                    {passedItems}/{totalItems} bài đạt
                  </span>
                )}
              </div>
              <Progress.Linear
                value={Math.min(100, grade)}
                aria-label={`Điểm tổng kết ${grade.toFixed(1)} phần trăm`}
              />
            </div>
          );
        },
      },
    ];

    // Add Dynamic Columns for each Graded Item
    columnsData.forEach((itemCol) => {
      const typeLabel = ITEM_TYPE_LABELS[itemCol.itemType] ?? itemCol.itemType;
      const weightPct = (itemCol.weight * 100).toFixed(0);
      const thresholdPct = Math.round(itemCol.passingThreshold || 80);
      const hasLocation = itemCol.weekNumber > 0 || Boolean(itemCol.lessonTitle);
      const fullLocationText = [
        itemCol.weekNumber > 0
          ? itemCol.weekTitle
            ? `Tuần ${itemCol.weekNumber}: ${itemCol.weekTitle}`
            : `Tuần ${itemCol.weekNumber}`
          : "",
        itemCol.lessonTitle,
      ]
        .filter(Boolean)
        .join(" › ");

      cols.push({
        id: `item_${itemCol.itemId}`,
        header: () => (
          <Tooltip
            content={
              <div className="space-y-1 max-w-xs">
                {fullLocationText && <div className="text-xs opacity-80">{fullLocationText}</div>}
                <div className="font-semibold">{itemCol.itemTitle}</div>
                <div className="text-xs opacity-90">
                  {typeLabel} • Trọng số {weightPct}% • Đạt ≥{thresholdPct}%
                </div>
                <div className="text-xs opacity-90">
                  Đã nộp: {itemCol.submittedCount}/{totalEnrolled} học viên
                  {itemCol.submittedCount > 0
                    ? ` • Điểm TB: ${itemCol.averageScore.toFixed(1)}`
                    : ""}
                </div>
              </div>
            }
          >
            <div className="min-w-48 max-w-64 space-y-1 text-left cursor-help">
              {hasLocation && (
                <div className="flex items-center gap-1 text-xs text-muted-foreground min-w-0">
                  {itemCol.weekNumber > 0 && (
                    <span className="font-semibold text-primary shrink-0">
                      Tuần {itemCol.weekNumber}
                    </span>
                  )}
                  {itemCol.weekNumber > 0 && itemCol.lessonTitle && (
                    <span aria-hidden="true">•</span>
                  )}
                  {itemCol.lessonTitle && <span className="truncate">{itemCol.lessonTitle}</span>}
                </div>
              )}
              <div className="text-xs font-semibold text-foreground leading-snug line-clamp-2 whitespace-normal">
                {itemCol.itemTitle}
              </div>
            </div>
          </Tooltip>
        ),
        cell: ({ row }) => {
          const cellData = cellsMapByUserId.get(row.original.userId)?.get(itemCol.itemId);

          if (!cellData || cellData.status === GradebookCellStatus.NOT_SUBMITTED) {
            return (
              <span
                title="Học viên chưa nộp bài tập này"
                className="inline-flex items-center text-muted-foreground/60 text-sm font-medium select-none"
              >
                <span aria-hidden="true">—</span>
                <span className="sr-only">Chưa nộp bài</span>
              </span>
            );
          }

          if (cellData.status === GradebookCellStatus.PENDING_GRADE) {
            return (
              <Tooltip content="Học viên đã nộp bài — bấm để mở Bàn làm việc Chấm bài">
                <Link
                  href={`/studio/courses/${courseId}/grading`}
                  className="inline-flex items-center gap-1 hover:opacity-85 transition-opacity"
                >
                  <Badge variant="warning" size="sm" className="gap-1">
                    <Clock className="size-3" aria-hidden="true" />
                    Chờ chấm
                  </Badge>
                </Link>
              </Tooltip>
            );
          }

          const prov = cellData.provenance.toUpperCase();
          const isPassed = cellData.isPassed;
          const hasSubmissionLink = Boolean(cellData.submissionId);

          return (
            <div className="min-w-28 space-y-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "text-sm font-bold tabular-nums",
                    isPassed ? "text-foreground" : "text-destructive",
                  )}
                >
                  {cellData.score.toFixed(1)}
                  <span className="text-xs text-muted-foreground font-normal">
                    /{itemCol.maxScore || 100}
                  </span>
                </span>
                {isPassed && (
                  <CheckCircle2
                    className="size-3.5 text-success inline shrink-0"
                    aria-hidden="true"
                  />
                )}
                {hasSubmissionLink && (
                  <Tooltip content="Xem hoặc ghi đè điểm tại Bàn làm việc Chấm bài">
                    <Link
                      href={`/studio/courses/${courseId}/grading`}
                      className="text-muted-foreground hover:text-primary transition-colors inline-flex items-center"
                      aria-label={`Mở bài chấm ${itemCol.itemTitle} của ${row.original.fullName}`}
                    >
                      <ExternalLink className="size-3" aria-hidden="true" />
                    </Link>
                  </Tooltip>
                )}
              </div>

              <div className="flex items-center gap-1">
                {prov === "INSTRUCTOR" && (
                  <Badge variant="primary" size="sm" className="gap-0.5">
                    <ShieldCheck className="size-3" aria-hidden="true" /> Giảng viên
                  </Badge>
                )}
                {prov === "TA" && (
                  <Badge variant="primary" size="sm" className="gap-0.5">
                    <UserCheck className="size-3" aria-hidden="true" /> TA
                  </Badge>
                )}
                {prov === "PEER" && (
                  <Badge variant="secondary" size="sm" className="gap-0.5">
                    <Users className="size-3" aria-hidden="true" /> Bạn học
                  </Badge>
                )}
                {prov === "AUTO" && <span className="text-xs text-muted-foreground">Tự động</span>}
              </div>
            </div>
          );
        },
      });
    });

    return cols;
  }, [
    cellsMapByUserId,
    columnsData,
    courseId,
    courseTitle,
    handleSortToggle,
    sortBy,
    sortOrder,
    totalEnrolled,
  ]);

  const table = useReactTable({
    data: rowsData,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
  });

  const pageStart = totalFilteredStudents === 0 ? 0 : pageIndex * PAGE_SIZE + 1;
  const pageEnd = Math.min(totalFilteredStudents, (pageIndex + 1) * PAGE_SIZE);

  return (
    <Tooltip.Provider delay={200}>
      <div className="min-h-screen bg-background text-foreground flex flex-col">
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
          {/* Compact Header Title & Side-by-Side Actions */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 bg-card px-5 py-4 rounded-2xl border border-border shadow-sm">
            <div className="space-y-1 min-w-0 max-w-2xl">
              <div className="flex items-center gap-2">
                <GraduationCap className="size-5 text-primary shrink-0" aria-hidden="true" />
                <h1 className="text-xl font-black text-foreground tracking-tight">
                  Sổ điểm Khóa học
                </h1>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {courseTitle} • Theo dõi ma trận điểm số theo ngưỡng đạt từng bài và tiến độ hoàn
                thành theo thời gian thực.
              </p>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 w-full sm:w-auto">
              <Menu>
                <Menu.Trigger
                  render={
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      disabled={isExporting || totalEnrolled === 0}
                      className="flex-1 sm:flex-none gap-1.5 shrink-0"
                    />
                  }
                >
                  <Download className="size-4" aria-hidden="true" />
                  <span>{isExporting ? "Đang xuất CSV…" : "Xuất file CSV"}</span>
                  <ChevronDown className="size-3.5 opacity-70" aria-hidden="true" />
                </Menu.Trigger>
                <Menu.Content align="end" className="min-w-60">
                  <Menu.Item
                    onClick={() => handleExportCSV("ALL")}
                    disabled={isExporting || totalEnrolled === 0}
                  >
                    <Download className="size-4 text-primary shrink-0" aria-hidden="true" />
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold">Xuất toàn bộ lớp</span>
                      <span className="text-xs text-muted-foreground">
                        Tất cả {totalEnrolled} học viên ghi danh (đủ các trang)
                      </span>
                    </div>
                  </Menu.Item>
                  {hasActiveFilters && (
                    <Menu.Item
                      onClick={() => handleExportCSV("FILTERED")}
                      disabled={isExporting || totalFilteredStudents === 0}
                    >
                      <Search
                        className="size-4 text-muted-foreground shrink-0"
                        aria-hidden="true"
                      />
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold">Xuất theo bộ lọc hiện tại</span>
                        <span className="text-xs text-muted-foreground">
                          {totalFilteredStudents} học viên khớp điều kiện lọc
                        </span>
                      </div>
                    </Menu.Item>
                  )}
                </Menu.Content>
              </Menu>

              <Button
                type="button"
                variant="filled"
                size="sm"
                render={<Link href={`/studio/courses/${courseId}/grading`} />}
                className="flex-1 sm:flex-none gap-1.5 shrink-0"
              >
                <UserCheck className="size-4" aria-hidden="true" />
                <span>Bàn làm việc Chấm bài</span>
              </Button>
            </div>
          </div>

          {/* Unified Compact KPI Strip (single calm surface with subtle dividers) */}
          <dl className="bg-card rounded-2xl border border-border shadow-sm grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
            <div className="px-5 py-3.5 space-y-1">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Users className="size-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>Tổng học viên ghi danh</span>
              </dt>
              <dd>
                {isLoading ? (
                  <Skeleton className="h-7 w-16" />
                ) : (
                  <span className="text-2xl font-bold text-foreground tabular-nums">
                    {totalEnrolled}
                  </span>
                )}
              </dd>
            </div>

            <div className="px-5 py-3.5 space-y-1">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Award className="size-3.5 text-success shrink-0" aria-hidden="true" />
                <span>Tỷ lệ tốt nghiệp</span>
              </dt>
              <dd>
                {isLoading ? (
                  <Skeleton className="h-7 w-20" />
                ) : (
                  <div className="flex items-baseline gap-2">
                    <span
                      className={cn(
                        "text-2xl font-bold tabular-nums",
                        completedCount > 0 ? "text-success" : "text-muted-foreground",
                      )}
                    >
                      {completionRate.toFixed(1)}%
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      ({completedCount}/{totalEnrolled})
                    </span>
                  </div>
                )}
              </dd>
            </div>

            <div className="px-5 py-3.5 space-y-1">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <TrendingUp className="size-3.5 text-warning-text shrink-0" aria-hidden="true" />
                <span>Điểm trung bình toàn lớp</span>
              </dt>
              <dd>
                {isLoading ? (
                  <Skeleton className="h-7 w-20" />
                ) : (
                  <span className="text-2xl font-bold text-foreground tabular-nums">
                    {classAverageGrade.toFixed(1)}%
                  </span>
                )}
              </dd>
            </div>
          </dl>

          {/* Unified Toolbar: Single-Row Status Filter Chips + Flexible Search (synced with Grading Cockpit) */}
          <div className="bg-card p-3.5 rounded-2xl border border-border shadow-sm">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5 shrink-0">
                {(
                  [
                    { id: "ALL", label: "Tất cả" },
                    { id: "COMPLETED", label: "Đã tốt nghiệp" },
                    { id: "IN_PROGRESS", label: "Đang học" },
                    { id: "ACTIVE", label: "Chưa bắt đầu" },
                  ] as const
                ).map((chip) => (
                  <Chip
                    key={chip.id}
                    variant="filter"
                    selected={statusFilter === chip.id}
                    onClick={() => {
                      setStatusFilter(chip.id);
                      setPageIndex(0);
                    }}
                    className="shrink-0"
                  >
                    {chip.label}
                  </Chip>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 flex-1 min-w-0">
                <div className="w-full sm:flex-1 sm:min-w-44 sm:max-w-64">
                  <Input
                    type="text"
                    placeholder="Tìm theo tên hoặc email sinh viên…"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPageIndex(0);
                    }}
                    startAdornment={<Search className="size-4" aria-hidden="true" />}
                  />
                </div>
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="text"
                    size="sm"
                    onClick={handleResetFilters}
                    className="gap-1 shrink-0"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    <span>Xóa lọc</span>
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* TanStack Table Data View */}
          {isLoading ? (
            <div
              aria-busy="true"
              className="bg-card rounded-2xl border border-border p-6 space-y-4"
            >
              <span className="sr-only" aria-live="polite">
                Đang tải ma trận Sổ điểm khóa học…
              </span>
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-border">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-4 w-24 hidden sm:block" />
                <Skeleton className="h-4 w-24 hidden md:block" />
                <Skeleton className="h-4 w-20" />
              </div>
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="flex items-center justify-between gap-4 py-2">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <Skeleton className="size-8 shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-36 max-w-full" />
                      <Skeleton className="h-3 w-48 max-w-full" />
                    </div>
                  </div>
                  <Skeleton className="h-6 w-16 shrink-0" />
                </div>
              ))}
            </div>
          ) : isError ? (
            <ErrorState
              title="Không thể tải Sổ điểm khóa học"
              description={error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ."}
              onRetry={() => refetch()}
            />
          ) : rowsData.length === 0 ? (
            <EmptyState
              icon={<GraduationCap className="size-6" aria-hidden="true" />}
              title={
                hasActiveFilters
                  ? "Không tìm thấy học viên phù hợp"
                  : "Chưa có dữ liệu học viên ghi danh"
              }
              description={
                hasActiveFilters
                  ? "Không có học viên nào khớp với từ khóa tìm kiếm hoặc trạng thái đang chọn."
                  : "Khi có học viên ghi danh và làm bài tập tính điểm, bảng điểm sẽ tự động cập nhật tại đây."
              }
            />
          ) : (
            <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
              {isMobile ? (
                <div className="divide-y divide-border">
                  {table.getRowModel().rows.map((row) => {
                    const student = row.original;
                    const totalItems = student.totalGradedItems || columnsData.length;
                    return (
                      <div key={row.id} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <ButtonPrimitive
                            type="button"
                            onClick={() =>
                              setSelectedStudent(
                                toStudentDetailRecord(student, courseId, courseTitle),
                              )
                            }
                            className="min-w-0 text-left cursor-pointer"
                          >
                            <div className="font-bold text-foreground truncate">
                              {student.fullName || "Học viên"}
                            </div>
                            <div className="text-xs font-mono text-muted-foreground truncate">
                              {student.email}
                            </div>
                          </ButtonPrimitive>
                          <div className="text-right shrink-0">
                            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-primary/10 text-primary">
                              {student.finalWeightedGrade.toFixed(1)}%
                            </span>
                            {totalItems > 0 && (
                              <div className="text-xs text-muted-foreground mt-1">
                                {student.passedItemsCount}/{totalItems} bài đạt
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-2">
                          {columnsData.map((col) => {
                            const cellData = student.cells.find((c) => c.itemId === col.itemId);
                            return (
                              <div
                                key={col.itemId}
                                className="flex items-center justify-between gap-2 text-xs bg-muted/40 rounded-xl px-3 py-2"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  {(col.weekNumber > 0 || col.lessonTitle) && (
                                    <div className="text-xs text-muted-foreground truncate">
                                      {col.weekNumber > 0 ? `Tuần ${col.weekNumber}` : ""}
                                      {col.weekNumber > 0 && col.lessonTitle ? " • " : ""}
                                      {col.lessonTitle}
                                    </div>
                                  )}
                                  <div className="font-medium text-foreground leading-snug line-clamp-2">
                                    {col.itemTitle}
                                  </div>
                                </div>
                                <span className="font-mono font-bold shrink-0">
                                  {!cellData ||
                                  cellData.status === GradebookCellStatus.NOT_SUBMITTED ? (
                                    <span className="text-muted-foreground font-normal">
                                      Chưa nộp
                                    </span>
                                  ) : cellData.status === GradebookCellStatus.PENDING_GRADE ? (
                                    <Badge variant="warning" size="sm">
                                      Chờ chấm
                                    </Badge>
                                  ) : (
                                    <span
                                      className={
                                        cellData.isPassed ? "text-foreground" : "text-destructive"
                                      }
                                    >
                                      {cellData.score.toFixed(1)}/{col.maxScore || 100}
                                    </span>
                                  )}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Table borderless>
                  <Table.Header>
                    {table.getHeaderGroups().map((headerGroup) => (
                      <Table.Row key={headerGroup.id}>
                        {headerGroup.headers.map((header) => (
                          <Table.Head
                            key={header.id}
                            sticky={header.column.id === "student" ? "left" : undefined}
                          >
                            {header.isPlaceholder
                              ? null
                              : flexRender(header.column.columnDef.header, header.getContext())}
                          </Table.Head>
                        ))}
                      </Table.Row>
                    ))}
                  </Table.Header>
                  <Table.Body>
                    {table.getRowModel().rows.map((row) => (
                      <Table.Row key={row.id}>
                        {row.getVisibleCells().map((cell) => (
                          <Table.Cell
                            key={cell.id}
                            sticky={cell.column.id === "student" ? "left" : undefined}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </Table.Cell>
                        ))}
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              )}

              {/* Pagination Footer */}
              {totalFilteredStudents > PAGE_SIZE && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-border bg-muted/20 text-xs text-muted-foreground">
                  <span>
                    Hiển thị{" "}
                    <strong className="text-foreground">
                      {pageStart}–{pageEnd}
                    </strong>{" "}
                    trên tổng <strong className="text-foreground">{totalFilteredStudents}</strong>{" "}
                    học viên
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      disabled={pageIndex === 0}
                      onClick={() => setPageIndex((prev) => Math.max(0, prev - 1))}
                      className="gap-1"
                    >
                      <ChevronLeft className="size-3.5" aria-hidden="true" />
                      <span>Trang trước</span>
                    </Button>
                    <span className="px-2 font-medium text-foreground tabular-nums">
                      Trang {pageIndex + 1} / {totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      disabled={!data?.nextPageToken}
                      onClick={() => setPageIndex((prev) => prev + 1)}
                      className="gap-1"
                    >
                      <span>Trang sau</span>
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>

        {/* Interactive Student Detail Dossier Modal (lazy-loaded on demand) */}
        {selectedStudent !== null && (
          <InstructorStudentDetailModal
            open={true}
            onOpenChange={(open) => {
              if (!open) setSelectedStudent(null);
            }}
            student={selectedStudent}
            students={studentRecords}
            onSelectStudent={(student) => setSelectedStudent(student)}
            courseTitle={courseTitle}
            courseId={courseId}
            nudgedStudentIds={nudgedStudentIds}
            isNudged={nudgedStudentIds.has(selectedStudent.userId)}
            onSendReminder={handleSendReminder}
          />
        )}
      </div>
    </Tooltip.Provider>
  );
}
