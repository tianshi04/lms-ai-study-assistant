"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, CourseStatus, type Course } from "@/gen/catalog/v1/catalog_pb";
import { useToast } from "@/components/ui/Toast";
import { Dialog } from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { Progress } from "@/components/ui/Progress";
import { DropdownMenu } from "@/components/ui/Menu";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { PartnerLogo } from "@/components/course/PartnerLogo";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/providers/AuthProvider";
import { invalidateCourseCatalogCaches, useMyOrganizationsQuery } from "@/lib/query_hooks";
import { hasOrgTeachingRole, isOrgCourseCreator } from "@/lib/org_permissions";
import { useRouter } from "next/navigation";
import { usePageAction } from "@/lib/ai_page_actions";
import { usePageOutline } from "@/lib/ai_page_outline";

import {
  BookOpen,
  Plus,
  AlertTriangle,
  Pencil,
  Users,
  Megaphone,
  Trash2,
  ArrowRight,
  MoreVertical,
  Clock,
  Award,
  ExternalLink,
  Settings,
  Search,
  X,
} from "lucide-react";

type CourseFilterTab = "ALL" | "PUBLISHED" | "DRAFT" | "PENDING_REVIEW";

const emptySubscribe = () => () => {};

function getStatusBadge(status: CourseStatus) {
  switch (status) {
    case CourseStatus.DRAFT:
      return (
        <Badge variant="warning" size="sm">
          Bản nháp
        </Badge>
      );
    case CourseStatus.PENDING_REVIEW:
      return (
        <Badge variant="primary" size="sm">
          Chờ duyệt
        </Badge>
      );
    case CourseStatus.PUBLISHED:
      return (
        <Badge variant="success" size="sm">
          Đã xuất bản
        </Badge>
      );
    case CourseStatus.REJECTED:
      return (
        <Badge variant="destructive" size="sm">
          Từ chối
        </Badge>
      );
    default:
      return (
        <Badge variant="muted" size="sm">
          Đã xuất bản
        </Badge>
      );
  }
}

function getCardSurfaceClass(status: CourseStatus): string {
  switch (status) {
    case CourseStatus.DRAFT:
      return "bg-muted/55 border-dashed border-border hover:border-warning/60 hover:bg-card";
    case CourseStatus.REJECTED:
      return "bg-muted/55 border-dashed border-destructive/45 hover:border-destructive/70 hover:bg-card";
    case CourseStatus.PENDING_REVIEW:
      return "bg-card border-primary/35 hover:border-primary/60 shadow-sm";
    default:
      return "bg-card border-border hover:border-primary/40 shadow-sm hover:shadow-md";
  }
}

export default function InstructorCoursesPage() {
  const { isAuthenticated, userId, userRole, isInstructorOrAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: orgsLoading } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const canAuthorCourses = isInstructorOrAdmin || isOrgCourseCreator(myOrgs);
  const hasStudioTeachingRole = canAuthorCourses || hasOrgTeachingRole(myOrgs);
  const queryClient = useQueryClient();
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<CourseFilterTab>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [deletingCourseTarget, setDeletingCourseTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const toast = useToast();

  const statusCounts = useMemo(() => {
    let published = 0;
    let draft = 0;
    let pending = 0;
    for (const c of courses) {
      if (c.status === CourseStatus.DRAFT || c.status === CourseStatus.REJECTED) draft += 1;
      else if (c.status === CourseStatus.PENDING_REVIEW) pending += 1;
      else if (c.status === CourseStatus.PUBLISHED) published += 1;
    }
    return { total: courses.length, published, draft, pending };
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return courses.filter((c) => {
      if (statusFilter === "PUBLISHED" && c.status !== CourseStatus.PUBLISHED) return false;
      if (
        statusFilter === "DRAFT" &&
        c.status !== CourseStatus.DRAFT &&
        c.status !== CourseStatus.REJECTED
      )
        return false;
      if (statusFilter === "PENDING_REVIEW" && c.status !== CourseStatus.PENDING_REVIEW)
        return false;
      if (q) {
        const matchTitle = c.title.toLowerCase().includes(q);
        const matchPartner = (c.partnerName || "").toLowerCase().includes(q);
        if (!matchTitle && !matchPartner) return false;
      }
      return true;
    });
  }, [courses, statusFilter, searchQuery]);

  const hasActiveFilters = statusFilter !== "ALL" || searchQuery.trim().length > 0;

  const router = useRouter();

  usePageOutline(() => [
    "Khóa học giảng dạy:",
    ...courses.map(
      (course) =>
        `- "${course.title}" (${CourseStatus[course.status]}) — /studio/courses/${course.id}/curriculum`,
    ),
  ]);

  usePageAction({
    id: "open-create-course-modal",
    label: "Mở trang tạo khóa học mới",
    policy: "auto",
    enabled: canAuthorCourses,
    run: () => {
      router.push("/studio/courses/new");
      return "Đã chuyển tới trang tạo khóa học mới.";
    },
  });
  useEffect(() => {
    let ignore = false;
    async function loadData() {
      try {
        const client = getRpcClient(CatalogService);
        const res = await client.listInstructorCourses({ pageSize: 50 });
        if (!ignore) {
          setCourses(res.courses);
          setLoading(false);
        }
      } catch (err) {
        console.error("Failed to load instructor courses:", err);
        if (!ignore) setLoading(false);
      }
    }
    loadData();
    return () => {
      ignore = true;
    };
  }, []);

  const refreshCourses = async () => {
    try {
      const client = getRpcClient(CatalogService);
      const res = await client.listInstructorCourses({ pageSize: 50 });
      setCourses(res.courses);
    } catch (err) {
      console.error("Failed to refresh instructor courses:", err);
    }
  };

  const handleDeleteCourse = (
    courseId: string,
    courseTitle: string,
    status?: CourseStatus,
    ownerId?: string,
  ) => {
    const isCourseOwner = Boolean(userId && ownerId && ownerId === userId);
    if (!canAuthorCourses && !isCourseOwner) {
      toast.error("Tài khoản Học viên không có quyền xóa khóa học.");
      return;
    }
    if (status === CourseStatus.PUBLISHED) {
      toast.error(
        `Không thể xóa khóa học "${courseTitle}" vì khóa học đã được xuất bản. Vui lòng liên hệ Quản trị viên hệ thống để được hỗ trợ.`,
      );
      return;
    }
    setDeletingCourseTarget({ id: courseId, title: courseTitle });
  };

  const executeDeleteCourse = async () => {
    if (!deletingCourseTarget) return;
    try {
      const client = getRpcClient(CatalogService);
      await client.deleteCourse({ id: deletingCourseTarget.id });
      await invalidateCourseCatalogCaches(queryClient, deletingCourseTarget.id);
      toast.success(`Đã xóa thành công khóa học "${deletingCourseTarget.title}".`);
      await refreshCourses();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Không thể xóa khóa học.";
      toast.error(msg);
    } finally {
      setDeletingCourseTarget(null);
    }
  };

  return (
    <main className="@container w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 flex-1 space-y-5">
      {/* Compact Studio Header (synced with Grading, Gradebook, Learners, Q&A) */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col @5xl:flex-row @5xl:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0 max-w-xl">
          <div className="flex items-center gap-2">
            <BookOpen className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground tracking-tight">
              Khóa học Giảng dạy
            </h1>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Biên soạn chương trình học, quản lý sổ điểm, học viên và thông báo cho các khóa học bạn
            phụ trách.
          </p>
        </div>

        <div className="flex flex-wrap @5xl:flex-nowrap items-center justify-between @5xl:justify-end gap-x-5 gap-y-3 min-w-0 @5xl:shrink-0">
          {!loading && (
            <dl className="flex flex-wrap items-center gap-x-4 @sm:gap-x-5 gap-y-2">
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground whitespace-nowrap">Tổng khóa</dt>
                <dd className="text-lg font-bold text-foreground tabular-nums leading-tight">
                  {statusCounts.total}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground whitespace-nowrap">Đã xuất bản</dt>
                <dd
                  className={cn(
                    "text-lg font-bold tabular-nums leading-tight",
                    statusCounts.published > 0 ? "text-success" : "text-muted-foreground",
                  )}
                >
                  {statusCounts.published}
                </dd>
              </div>
              <div className="min-w-0 flex flex-col-reverse">
                <dt className="text-xs text-muted-foreground whitespace-nowrap">Bản nháp</dt>
                <dd
                  className={cn(
                    "text-lg font-bold tabular-nums leading-tight",
                    statusCounts.draft > 0 ? "text-warning-text" : "text-muted-foreground",
                  )}
                >
                  {statusCounts.draft}
                </dd>
              </div>
            </dl>
          )}

          {!loading && canAuthorCourses && (
            <div className="hidden @5xl:block h-8 w-px bg-border/80 shrink-0" aria-hidden="true" />
          )}

          {canAuthorCourses && (
            <Button
              variant="filled"
              size="sm"
              render={<Link href="/studio/courses/new" />}
              className="gap-1.5 shrink-0"
            >
              <Plus className="size-4 shrink-0" aria-hidden="true" />
              <span>{"Soạn Khóa Học Mới"}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Role Warning Banner if user is Learner without org teaching role */}
      {isMounted &&
        userRole &&
        !loading &&
        !orgsLoading &&
        !hasStudioTeachingRole &&
        courses.length === 0 && (
          <div className="px-4 py-3 rounded-xl bg-muted border border-border border-s-2 border-s-warning text-xs flex items-center gap-2.5">
            <AlertTriangle className="size-4 text-warning-text shrink-0" aria-hidden="true" />
            <span className="text-muted-foreground">
              <strong className="text-foreground">Lưu ý phân quyền:</strong> Bạn đang xem ở chế độ
              đọc với tài khoản Học viên. Chỉ Giảng viên mới có quyền tạo và chỉnh sửa khóa học.
            </span>
          </div>
        )}

      {/* Unified Filter & Search Toolbar */}
      {!loading && courses.length > 0 && (
        <div className="bg-card p-3.5 rounded-2xl border border-border shadow-sm">
          <div className="flex flex-col @3xl:flex-row @3xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Chip
                variant="filter"
                selected={statusFilter === "ALL"}
                onClick={() => setStatusFilter("ALL")}
                className="shrink-0"
              >
                Tất cả ({statusCounts.total})
              </Chip>
              <Chip
                variant="filter"
                selected={statusFilter === "PUBLISHED"}
                onClick={() => setStatusFilter("PUBLISHED")}
                className="shrink-0"
              >
                Đã xuất bản ({statusCounts.published})
              </Chip>
              <Chip
                variant="filter"
                selected={statusFilter === "DRAFT"}
                onClick={() => setStatusFilter("DRAFT")}
                className="shrink-0"
              >
                Bản nháp ({statusCounts.draft})
              </Chip>
              {(statusCounts.pending > 0 || statusFilter === "PENDING_REVIEW") && (
                <Chip
                  variant="filter"
                  selected={statusFilter === "PENDING_REVIEW"}
                  onClick={() => setStatusFilter("PENDING_REVIEW")}
                  className="shrink-0"
                >
                  Chờ duyệt ({statusCounts.pending})
                </Chip>
              )}
            </div>

            <div className="flex items-center gap-2 min-w-0 w-full @3xl:w-auto @3xl:flex-1 @3xl:justify-end">
              <div className="flex-1 min-w-0 @3xl:min-w-64 @3xl:max-w-sm">
                <Input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm theo tên khóa học, đối tác…"
                  aria-label="Tìm kiếm khóa học giảng dạy"
                  startAdornment={
                    <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  }
                />
              </div>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="text"
                  size="sm"
                  onClick={() => {
                    setStatusFilter("ALL");
                    setSearchQuery("");
                  }}
                  className="gap-1 shrink-0"
                >
                  <X className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Xóa lọc</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Courses Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Progress.Circular size="sm" className="me-3 shrink-0" />
          <span aria-live="polite">{"Đang tải danh sách khóa học…"}</span>
        </div>
      ) : courses.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="size-6 text-primary" aria-hidden="true" />}
          title="Chưa có khóa học nào được tạo"
          description="Bắt đầu xây dựng khóa học đầu tiên của bạn với cấu trúc tuần học, video, bài đọc, ngân hàng câu hỏi và bài tập đánh giá."
          action={
            canAuthorCourses ? (
              <Button variant="filled" size="sm" render={<Link href="/studio/courses/new" />}>
                <Plus className="size-4" aria-hidden="true" />
                <span>{"Tạo khóa học đầu tiên"}</span>
              </Button>
            ) : undefined
          }
        />
      ) : filteredCourses.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-8">
          <EmptyState
            size="sm"
            icon={<Search className="size-5 text-muted-foreground" aria-hidden="true" />}
            title="Không tìm thấy khóa học phù hợp"
            description="Không có khóa học nào khớp với trạng thái hoặc từ khóa tìm kiếm hiện tại."
          />
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
          {filteredCourses.map((course) => {
            const isEditableDraft =
              course.status === CourseStatus.DRAFT || course.status === CourseStatus.REJECTED;
            return (
              <article
                key={course.id}
                className={cn(
                  "min-w-0 row-span-3 grid grid-rows-subgrid gap-y-3.5 rounded-2xl p-5 group border transition-[border-color,box-shadow,background-color]",
                  getCardSurfaceClass(course.status),
                )}
              >
                {/* Header: Partner Logo + Status Badge (wraps cleanly) + Context Menu */}
                <header className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <div className="min-w-0 max-w-full">
                      <PartnerLogo
                        logoUrl={course.partnerLogoUrl}
                        partnerName={course.partnerName || "LMS AI Platform"}
                      />
                    </div>
                    {getStatusBadge(course.status)}
                  </div>

                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger
                      render={
                        <IconButton
                          variant="standard"
                          size="xs"
                          aria-label="Thao tác khóa học"
                          className="text-muted-foreground hover:text-foreground shrink-0 -me-1 -mt-0.5"
                        >
                          <MoreVertical className="size-4" aria-hidden="true" />
                        </IconButton>
                      }
                    />
                    <DropdownMenu.Content align="end">
                      <DropdownMenu.Item render={<Link href={`/studio/courses/${course.id}`} />}>
                        <Pencil className="size-4 text-primary" aria-hidden="true" />
                        <span>Biên soạn bài giảng</span>
                      </DropdownMenu.Item>

                      <DropdownMenu.Item
                        render={<Link href={`/studio/courses/${course.id}/settings`} />}
                      >
                        <Settings className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>Cài đặt &amp; Thông tin khóa học</span>
                      </DropdownMenu.Item>

                      <DropdownMenu.Item
                        render={<Link href={`/studio/courses/${course.id}/learners`} />}
                      >
                        <Users className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>Danh sách học viên</span>
                      </DropdownMenu.Item>

                      <DropdownMenu.Item
                        render={<Link href={`/studio/courses/${course.id}/announcements`} />}
                      >
                        <Megaphone className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>Thông báo khóa học</span>
                      </DropdownMenu.Item>

                      <DropdownMenu.Item
                        render={<Link href={`/courses/${course.id}`} target="_blank" />}
                      >
                        <ExternalLink className="size-4 text-muted-foreground" aria-hidden="true" />
                        <span>Xem trang học viên</span>
                      </DropdownMenu.Item>

                      <DropdownMenu.Separator className="my-1 h-px bg-border/60" />

                      <DropdownMenu.Item
                        onClick={() =>
                          handleDeleteCourse(course.id, course.title, course.status, course.ownerId)
                        }
                        className="text-destructive hover:bg-destructive/10 data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        <span>Xóa khóa học</span>
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                </header>

                {/* Course Title & Description */}
                <div className="min-w-0">
                  <Link href={`/studio/courses/${course.id}`} className="block group/title">
                    <h3 className="font-bold text-base text-foreground mb-1.5 min-w-0 line-clamp-2 leading-snug group-hover/title:text-primary transition-colors">
                      {course.title}
                    </h3>
                  </Link>
                  <p className="text-xs text-muted-foreground min-w-0 line-clamp-2 leading-relaxed">
                    {course.description || "Chưa có mô tả khóa học."}
                  </p>
                </div>

                {/* Single Clean Footer: Wraps gracefully on narrow cards without overlapping */}
                <footer className="self-end pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground min-w-0">
                    <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
                      <Clock
                        className="size-3.5 shrink-0 text-muted-foreground/70"
                        aria-hidden="true"
                      />
                      <span>{course.weekModules.length} tuần</span>
                    </span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <Award
                        className="size-3.5 shrink-0 text-muted-foreground/70"
                        aria-hidden="true"
                      />
                      <span
                        className={
                          course.financialAidEnabled
                            ? "text-success font-medium"
                            : "text-muted-foreground"
                        }
                      >
                        {course.financialAidEnabled ? "Học bổng" : "Không học bổng"}
                      </span>
                    </span>
                  </div>

                  <Button
                    variant={isEditableDraft ? "tonal" : "outlined"}
                    size="xs"
                    render={<Link href={`/studio/courses/${course.id}`} />}
                    className="ms-auto shrink-0 gap-1"
                  >
                    <span>{isEditableDraft ? "Tiếp tục soạn" : "Biên soạn"}</span>
                    <span className="sr-only"> {course.title}</span>
                    <ArrowRight
                      className="size-3.5 shrink-0 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5 transition-transform"
                      aria-hidden="true"
                    />
                  </Button>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(deletingCourseTarget)}
        onOpenChange={(open: boolean) => {
          if (!open) setDeletingCourseTarget(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />} />
            <Dialog.Title>Xác nhận xóa khóa học</Dialog.Title>
            <Dialog.Description>
              {deletingCourseTarget
                ? `Bạn có chắc chắn muốn xóa khóa học "${deletingCourseTarget.title}"? Thao tác này không thể hoàn tác.`
                : ""}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setDeletingCourseTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
              onClick={executeDeleteCourse}
            >
              Xóa khóa học
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </main>
  );
}
