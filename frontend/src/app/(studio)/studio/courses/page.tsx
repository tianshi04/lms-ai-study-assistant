"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { getRpcClient } from "@/lib/connect_client";
import { CatalogService, CourseStatus, type Course } from "@/gen/catalog/v1/catalog_pb";
import { useToast } from "@/components/ui/Toast";
import { Dialog } from "@/components/ui/Dialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { Progress } from "@/components/ui/Progress";
import { DropdownMenu } from "@/components/ui/Menu";
import { IconButton } from "@/components/ui/IconButton";
import { EmptyState } from "@/components/ui/EmptyState";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/components/providers/AuthProvider";
import { invalidateCourseCatalogCaches } from "@/lib/query_hooks";
import { useRouter } from "next/navigation";
import { usePageAction } from "@/lib/ai_page_actions";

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
} from "lucide-react";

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
        <Badge variant="primary" size="sm" className="animate-pulse">
          Chờ kiểm duyệt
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

export default function InstructorCoursesPage() {
  const { userRole, isInstructorOrAdmin } = useAuth();
  const queryClient = useQueryClient();
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingCourseTarget, setDeletingCourseTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const toast = useToast();

  const router = useRouter();

  usePageAction({
    id: "open-create-course-modal",
    label: "Mở trang tạo khóa học mới",
    policy: "auto",
    enabled: isInstructorOrAdmin,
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

  const handleDeleteCourse = (courseId: string, courseTitle: string, status?: CourseStatus) => {
    if (!isInstructorOrAdmin) {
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
    <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 flex-1 space-y-5">
      {/* Compact Studio Header */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <BookOpen className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground tracking-tight">
              Khóa học Giảng dạy
            </h1>
            <Badge variant="muted" size="sm">
              {courses.length} khóa
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Biên soạn chương trình học, quản lý sổ điểm, học viên và thông báo cho các khóa học bạn
            phụ trách.
          </p>
        </div>

        <Button
          variant="filled"
          size="sm"
          render={<Link href="/studio/courses/new" />}
          className="gap-1.5 font-semibold shrink-0"
        >
          <Plus className="size-4" aria-hidden="true" />
          <span>{"Soạn Khóa Học Mới"}</span>
        </Button>
      </div>

      {/* Role Warning Banner if user is Learner */}
      {isMounted && userRole && !isInstructorOrAdmin && (
        <div className="p-4 rounded-2xl bg-warning/10 border border-warning/25 text-warning-text text-sm flex items-center gap-3">
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <span>
            <strong>{"Lưu ý phân quyền:"}</strong>{" "}
            {
              "Bạn đang xem ở chế độ đọc với tài khoản Học viên (Learner). Chỉ Giảng viên mới có quyền tạo và chỉnh sửa khóa học."
            }
          </span>
        </div>
      )}

      {/* Courses Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground">
          <Progress.Circular size="sm" className="mr-3" />
          <span aria-live="polite">{"Đang tải danh sách khóa học…"}</span>
        </div>
      ) : courses.length === 0 ? (
        <EmptyState
          icon={<BookOpen className="size-6 text-primary" aria-hidden="true" />}
          title="Chưa có khóa học nào được tạo"
          description="Bắt đầu xây dựng khóa học đầu tiên của bạn với cấu trúc tuần học, video, bài đọc, ngân hàng câu hỏi và bài tập đánh giá."
          action={
            isInstructorOrAdmin ? (
              <Button variant="filled" size="sm" render={<Link href="/studio/courses/new" />}>
                <Plus className="size-4" aria-hidden="true" />
                <span>{"Tạo khóa học đầu tiên"}</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {courses.map((course) => (
            <Surface
              key={course.id}
              variant="low"
              shape="2xl"
              className="p-5 flex flex-col justify-between h-full group hover:shadow-md transition border border-border/60 hover:border-primary/30"
            >
              <div>
                {/* Header: Partner Name + Status + Context Menu Dropdown */}
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-surface-container text-on-surface-variant border border-outline-variant/70 truncate">
                      {course.partnerName}
                    </span>
                    {getStatusBadge(course.status)}
                  </div>

                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger
                      render={
                        <IconButton
                          variant="standard"
                          size="xs"
                          aria-label="Thao tác khóa học"
                          className="text-muted-foreground hover:text-foreground -mr-1"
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
                        onClick={() => handleDeleteCourse(course.id, course.title, course.status)}
                        className="text-destructive hover:bg-destructive/10 data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        <span>Xóa khóa học</span>
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                </div>

                {/* Course Title & Description */}
                <Link href={`/studio/courses/${course.id}`} className="block group/title">
                  <h3 className="font-bold text-base sm:text-lg text-foreground mb-1.5 min-w-0 line-clamp-2 leading-snug group-hover/title:text-primary transition-colors">
                    {course.title}
                  </h3>
                </Link>
                <p className="text-xs text-muted-foreground min-w-0 line-clamp-2 mb-4 leading-relaxed">
                  {course.description || "Chưa có mô tả khóa học."}
                </p>

                {/* Metadata Row */}
                <div className="flex items-center gap-4 text-xs text-muted-foreground pt-3 border-t border-border/40 mb-4">
                  <div className="flex items-center gap-1.5 font-medium">
                    <Clock className="size-3.5 text-muted-foreground/70" aria-hidden="true" />
                    <span>{course.weekModules.length} tuần học</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium">
                    <Award className="size-3.5 text-muted-foreground/70" aria-hidden="true" />
                    <span>
                      Học bổng:{" "}
                      <strong
                        className={
                          course.financialAidEnabled
                            ? "text-success font-semibold"
                            : "text-muted-foreground"
                        }
                      >
                        {course.financialAidEnabled ? "Bật" : "Tắt"}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Card Footer: Primary CTA Button */}
              <div className="pt-3 border-t border-border/60 flex items-center justify-end">
                <Button
                  variant="tonal"
                  size="sm"
                  render={<Link href={`/studio/courses/${course.id}`} />}
                  className="w-full sm:w-auto font-semibold gap-2"
                >
                  <span>Biên soạn bài giảng</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </Surface>
          ))}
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
            <Dialog.Icon icon={<Trash2 className="size-6 text-error" aria-hidden="true" />} />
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
              className="bg-error text-on-error hover:bg-destructive-hover active:bg-destructive-active"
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
