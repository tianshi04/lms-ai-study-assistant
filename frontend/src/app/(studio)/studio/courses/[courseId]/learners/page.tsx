"use client";

import { use, useMemo, useState, Suspense } from "react";
import {
  Users,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  X,
  CheckCircle2,
  Clock,
} from "lucide-react";
import { useCourseDetailQuery, useInstructorAnalyticsQuery } from "@/lib/query_hooks";
import type { EnrolledStudent } from "@/gen/catalog/v1/catalog_pb";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Progress } from "@/components/ui/Progress";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { cn } from "@/lib/utils";

import { usePageAction } from "@/lib/ai_page_actions";

type RosterFilter = "ALL" | "PAID" | "AUDIT" | "CERTIFIED" | "NOT_CERTIFIED";
type SortColumn = "none" | "progress" | "enrolledAt";

function formatDateVi(value?: string): string {
  if (!value) return "—";
  const trimmed = value.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return "—";
  return new Date(ms).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getTierDisplay(enrollmentType?: string): {
  label: string;
  variant: "secondary" | "outlined" | "muted" | "tertiary";
} {
  switch (enrollmentType) {
    case "PAID":
      return { label: "Chính thức", variant: "secondary" };
    case "PLUS":
      return { label: "Plus", variant: "secondary" };
    case "ENTERPRISE":
      return { label: "Doanh nghiệp", variant: "tertiary" };
    case "FINANCIAL_AID":
      return { label: "Học bổng", variant: "tertiary" };
    default:
      return { label: "Học thử", variant: "muted" };
  }
}

function CourseLearnersRosterContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const [filter, setFilter] = useState<RosterFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortColumn>("none");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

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

  const totalCourseItems = useMemo(() => {
    if (!activeCourse?.weekModules) return 0;
    return activeCourse.weekModules.reduce((acc, wm) => {
      const items = wm.lessons
        ? wm.lessons.reduce((lAcc, l) => lAcc + (l.items?.length || 0), 0)
        : 0;
      return acc + items;
    }, 0);
  }, [activeCourse]);

  const students = useMemo<EnrolledStudent[]>(() => analytics?.students || [], [analytics]);

  const counts = useMemo(() => {
    let paid = 0;
    let audit = 0;
    let certified = 0;
    for (const s of students) {
      if (s.enrollmentType === "AUDIT") {
        audit += 1;
      } else {
        paid += 1;
      }
      if (s.hasCertificate) {
        certified += 1;
      }
    }
    return {
      total: students.length,
      paid,
      audit,
      certified,
      notCertified: students.length - certified,
    };
  }, [students]);

  const filteredAndSortedStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = students.filter((s) => {
      if (filter === "PAID" && s.enrollmentType === "AUDIT") return false;
      if (filter === "AUDIT" && s.enrollmentType !== "AUDIT") return false;
      if (filter === "CERTIFIED" && !s.hasCertificate) return false;
      if (filter === "NOT_CERTIFIED" && s.hasCertificate) return false;

      if (q) {
        const matchName = s.userName.toLowerCase().includes(q);
        const matchEmail = s.userEmail.toLowerCase().includes(q);
        const matchId = s.userId.toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchId) return false;
      }
      return true;
    });

    if (sortBy === "none") return filtered;

    return [...filtered].sort((a, b) => {
      if (sortBy === "progress") {
        const diff = a.progressPercent - b.progressPercent;
        return sortDir === "asc" ? diff : -diff;
      }
      const aMs = a.enrolledAt ? Date.parse(a.enrolledAt) : 0;
      const bMs = b.enrolledAt ? Date.parse(b.enrolledAt) : 0;
      const safeA = Number.isNaN(aMs) ? 0 : aMs;
      const safeB = Number.isNaN(bMs) ? 0 : bMs;
      const diff = safeA - safeB;
      return sortDir === "asc" ? diff : -diff;
    });
  }, [students, filter, searchQuery, sortBy, sortDir]);

  const handleToggleSort = (column: "progress" | "enrolledAt") => {
    if (sortBy !== column) {
      setSortBy(column);
      setSortDir("desc");
    } else if (sortDir === "desc") {
      setSortDir("asc");
    } else {
      setSortBy("none");
    }
  };

  const renderSortIcon = (column: "progress" | "enrolledAt") => {
    if (sortBy !== column) {
      return <ArrowUpDown className="size-3.5 text-muted-foreground/70" aria-hidden="true" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp className="size-3.5 text-primary" aria-hidden="true" />
    ) : (
      <ArrowDown className="size-3.5 text-primary" aria-hidden="true" />
    );
  };

  const isLoading = loadingCourse || loadingAnalytics;
  const hasActiveFilters = filter !== "ALL" || searchQuery.trim() !== "";

  const filterOptions: Array<{ key: RosterFilter; label: string; count: number }> = [
    { key: "ALL", label: "Tất cả", count: counts.total },
    { key: "PAID", label: "Chính thức", count: counts.paid },
    { key: "AUDIT", label: "Học thử", count: counts.audit },
    { key: "CERTIFIED", label: "Có chứng chỉ", count: counts.certified },
    { key: "NOT_CERTIFIED", label: "Chưa nhận", count: counts.notCertified },
  ];

  usePageAction({
    id: "refresh-course-learners",
    label: "Làm mới thống kê và danh sách học viên của khóa học",
    policy: "auto",
    run: async () => {
      await refetch();
      return "Đã làm mới thống kê và danh sách học viên.";
    },
  });

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Header danh sách học viên (synced with Grading Cockpit & Gradebook) */}
        <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2">
              <Users className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black text-foreground tracking-tight">
                Danh sách Học viên
              </h1>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Theo dõi danh sách học viên ghi danh, tiến độ hoàn thành và trạng thái cấp chứng chỉ
              của khóa học.
            </p>
          </div>

          {!isLoading && (
            <dl className="flex items-center gap-5 px-1 shrink-0">
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Tổng học viên</dt>
                <dd className="text-lg font-bold text-foreground tabular-nums leading-tight">
                  {counts.total}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Chính thức</dt>
                <dd className="text-lg font-bold text-foreground tabular-nums leading-tight">
                  {counts.paid}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Học thử</dt>
                <dd
                  className={cn(
                    "text-lg font-bold tabular-nums leading-tight",
                    counts.audit > 0 ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {counts.audit}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground">Chứng chỉ</dt>
                <dd
                  className={cn(
                    "text-lg font-bold tabular-nums leading-tight",
                    counts.certified > 0 ? "text-success" : "text-muted-foreground",
                  )}
                >
                  {counts.certified}
                </dd>
              </div>
            </dl>
          )}
        </div>

        {/* Nội dung danh sách */}
        {isLoading ? (
          <div
            aria-busy="true"
            className="bg-card rounded-2xl border border-border p-6 space-y-4 shadow-sm"
          >
            <span className="sr-only" aria-live="polite">
              Đang tải danh sách học viên…
            </span>
            <div className="flex items-center justify-between gap-4 pb-3 border-b border-border">
              <Skeleton className="h-9 w-64" />
              <Skeleton className="h-8 w-80" />
            </div>
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-2">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <Skeleton className="size-9 shrink-0" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-40 max-w-full" />
                    <Skeleton className="h-3 w-56 max-w-full" />
                  </div>
                </div>
                <Skeleton className="h-5 w-28 shrink-0" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <ErrorState
            title="Không thể tải danh sách học viên"
            description={error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ."}
            onRetry={() => void refetch()}
          />
        ) : students.length === 0 ? (
          <EmptyState
            icon={<Users className="size-6" aria-hidden="true" />}
            title="Chưa có học viên nào ghi danh"
            description="Khi có học viên đăng ký khóa học này, thông tin danh sách và tình trạng chứng chỉ sẽ hiển thị tại đây."
          />
        ) : (
          <div className="space-y-4">
            {/* Thanh lọc & tìm kiếm (synced with Grading Cockpit & Gradebook) */}
            <div className="bg-card p-3.5 rounded-2xl border border-border shadow-sm">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
                  {filterOptions.map((opt) => (
                    <Chip
                      key={opt.key}
                      variant="filter"
                      selected={filter === opt.key}
                      onClick={() => setFilter(opt.key)}
                      className="shrink-0"
                    >
                      {opt.label} ({opt.count})
                    </Chip>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 flex-1 min-w-0">
                  <div className="w-full sm:flex-1 sm:min-w-44 sm:max-w-64">
                    <Input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Tìm theo tên hoặc email…"
                      aria-label="Tìm kiếm học viên theo tên hoặc email"
                      startAdornment={
                        <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                      }
                    />
                  </div>
                  {hasActiveFilters && (
                    <Button
                      type="button"
                      variant="text"
                      size="sm"
                      onClick={() => {
                        setFilter("ALL");
                        setSearchQuery("");
                      }}
                      className="gap-1 shrink-0"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                      <span>Xóa lọc</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* Bảng danh sách học viên */}
            <section className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
              {filteredAndSortedStudents.length === 0 ? (
                <div className="p-8">
                  <EmptyState
                    size="sm"
                    icon={<Search className="size-5" aria-hidden="true" />}
                    title="Không tìm thấy học viên phù hợp"
                    description="Không có học viên nào khớp với từ khóa tìm kiếm hoặc trạng thái đang chọn."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <Table.Header>
                      <Table.Row>
                        <Table.Head>
                          <span className="text-xs font-semibold">Học viên</span>
                        </Table.Head>
                        <Table.Head>
                          <span className="text-xs font-semibold">Gói học</span>
                        </Table.Head>
                        <Table.Head>
                          <ButtonPrimitive
                            type="button"
                            onClick={() => handleToggleSort("enrolledAt")}
                            className={cn(
                              "inline-flex items-center gap-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              sortBy === "enrolledAt"
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span>Ngày ghi danh</span>
                            {renderSortIcon("enrolledAt")}
                          </ButtonPrimitive>
                        </Table.Head>
                        <Table.Head className="min-w-44">
                          <ButtonPrimitive
                            type="button"
                            onClick={() => handleToggleSort("progress")}
                            className={cn(
                              "inline-flex items-center gap-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              sortBy === "progress"
                                ? "text-foreground"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span>Tiến độ khóa học</span>
                            {renderSortIcon("progress")}
                          </ButtonPrimitive>
                        </Table.Head>
                        <Table.Head>
                          <div className="text-right text-xs font-semibold">Chứng chỉ</div>
                        </Table.Head>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {filteredAndSortedStudents.map((student) => {
                        const tier = getTierDisplay(student.enrollmentType);
                        const totalItems =
                          student.totalCourseItems > 0
                            ? student.totalCourseItems
                            : totalCourseItems;
                        const completedItems =
                          student.totalCourseItems > 0
                            ? student.completedItemsCount
                            : totalItems > 0
                              ? Math.round((student.progressPercent / 100) * totalItems)
                              : 0;
                        const pct = Math.min(100, Math.max(0, Math.round(student.progressPercent)));

                        return (
                          <Table.Row key={student.userId}>
                            <Table.Cell>
                              <div className="flex items-center gap-3 min-w-0">
                                <Avatar name={student.userName} size="sm" className="shrink-0" />
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-foreground truncate">
                                    {student.userName}
                                  </div>
                                  <div className="text-xs text-muted-foreground truncate">
                                    {student.userEmail || "—"}
                                  </div>
                                </div>
                              </div>
                            </Table.Cell>

                            <Table.Cell>
                              <Badge variant={tier.variant} size="sm">
                                {tier.label}
                              </Badge>
                            </Table.Cell>

                            <Table.Cell>
                              <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                                {formatDateVi(student.enrolledAt)}
                              </span>
                            </Table.Cell>

                            <Table.Cell>
                              <div className="space-y-1.5 max-w-52">
                                <div className="flex items-baseline justify-between gap-2 text-xs">
                                  <span
                                    className={cn(
                                      "font-bold tabular-nums",
                                      pct >= 100
                                        ? "text-success"
                                        : pct > 0
                                          ? "text-foreground"
                                          : "text-muted-foreground",
                                    )}
                                  >
                                    {pct}%
                                  </span>
                                  {totalItems > 0 && (
                                    <span className="text-muted-foreground tabular-nums whitespace-nowrap">
                                      {completedItems}/{totalItems} bài
                                    </span>
                                  )}
                                </div>
                                <Progress.Linear
                                  value={pct}
                                  aria-label={`Tiến độ học tập ${pct}%`}
                                />
                              </div>
                            </Table.Cell>

                            <Table.Cell>
                              <div className="flex justify-end">
                                {student.hasCertificate ? (
                                  <div className="inline-flex flex-col items-end gap-0.5">
                                    <Badge variant="success" size="sm">
                                      <CheckCircle2
                                        className="size-3.5 text-success"
                                        aria-hidden="true"
                                      />
                                      <span>Đã nhận chứng chỉ</span>
                                    </Badge>
                                    {student.certificateIssuedAt && (
                                      <span className="text-xs text-muted-foreground tabular-nums">
                                        Cấp ngày {formatDateVi(student.certificateIssuedAt)}
                                      </span>
                                    )}
                                  </div>
                                ) : student.enrollmentType === "AUDIT" ? (
                                  <Badge variant="muted" size="sm">
                                    Không cấp (Học thử)
                                  </Badge>
                                ) : (
                                  <Badge variant="outlined" size="sm" className="gap-1">
                                    <Clock
                                      className="size-3 text-muted-foreground"
                                      aria-hidden="true"
                                    />
                                    <span>Chưa nhận</span>
                                  </Badge>
                                )}
                              </div>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table>
                </div>
              )}
            </section>
          </div>
        )}
      </main>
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
