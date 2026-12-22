"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { getRpcClient } from "@/lib/connect_client";
import {
  CatalogService,
  CourseStatus,
  CourseReviewAction,
  type Course,
} from "@/gen/catalog/v1/catalog_pb";
import { useToast } from "@/components/ui/Toast";
import { usePageAction } from "@/lib/ai_page_actions";
import { Dialog } from "@/components/ui/Dialog";

import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Surface } from "@/components/ui/Surface";
import { Tabs } from "@/components/ui/Tabs";
import { Textarea } from "@/components/ui/Textarea";
import { Progress } from "@/components/ui/Progress";
import { useAuth } from "@/components/providers/AuthProvider";
import { useReviewCourseMutation } from "@/lib/query_hooks";
import { PendingItemRevisionsPanel } from "@/components/dashboard/admin/PendingItemRevisionsPanel";
import { usePendingItemRevisionsQuery } from "@/lib/queries/useCatalogQueries";
import { Badge } from "@/components/ui/Badge";
import { Eye, XCircle } from "lucide-react";

type ReviewPortalTab = CourseStatus | "ITEM_REVISIONS";

const emptySubscribe = () => () => {};

export default function CourseReviewerPortalPage() {
  const { userRole, isInstructorOrAdmin: isReviewer } = useAuth();
  const reviewCourseMutation = useReviewCourseMutation();
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ReviewPortalTab>(CourseStatus.PENDING_REVIEW);
  const { data: pendingRevData } = usePendingItemRevisionsQuery("", 1, 1);
  const pendingRevisionsCount = pendingRevData?.totalCount ?? 0;

  // Modal State for Rejecting
  const [rejectingCourseId, setRejectingCourseId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const toast = useToast();

  usePageAction({
    id: "switch-admin-course-review-tab",
    label:
      "Chuyển tab kiểm duyệt khóa học (PENDING_REVIEW / PUBLISHED / REJECTED / ITEM_REVISIONS)",
    policy: "auto",
    paramsHint: "PENDING_REVIEW | PUBLISHED | REJECTED | ITEM_REVISIONS",
    run: (value) => {
      const normalized = (value || "").trim().toUpperCase();
      if (normalized === "PENDING_REVIEW" || normalized === "PENDING") {
        setActiveTab(CourseStatus.PENDING_REVIEW);
        return "Đã chuyển sang tab Khóa học chờ duyệt.";
      }
      if (normalized === "PUBLISHED") {
        setActiveTab(CourseStatus.PUBLISHED);
        return "Đã chuyển sang tab Khóa học đã xuất bản.";
      }
      if (normalized === "REJECTED") {
        setActiveTab(CourseStatus.REJECTED);
        return "Đã chuyển sang tab Khóa học bị từ chối.";
      }
      if (normalized === "ITEM_REVISIONS" || normalized === "REVISIONS") {
        setActiveTab("ITEM_REVISIONS");
        return "Đã chuyển sang tab Chỉnh sửa học liệu chờ duyệt.";
      }
      throw new Error("Tab kiểm duyệt không hợp lệ.");
    },
  });

  usePageAction({
    id: "refresh-admin-course-reviews",
    label: "Làm mới danh sách khóa học cần kiểm duyệt",
    policy: "auto",
    enabled: activeTab !== "ITEM_REVISIONS",
    run: async () => {
      if (activeTab !== "ITEM_REVISIONS") {
        await fetchCourses(activeTab);
      }
      return "Đã làm mới danh sách kiểm duyệt khóa học.";
    },
  });

  const fetchCourses = async (status: CourseStatus) => {
    try {
      setLoading(true);
      const client = getRpcClient(CatalogService);
      const res = await client.listInstructorCourses({
        pageSize: 50,
        statusFilter: status,
      });
      setCourses(res.courses);
    } catch (err) {
      console.error("Failed to load courses for review:", err);
      toast.error("Không thể tải danh sách kiểm duyệt khóa học.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "ITEM_REVISIONS") return;
    const statusFilter: CourseStatus = activeTab;
    let ignore = false;
    async function load() {
      try {
        setLoading(true);
        const client = getRpcClient(CatalogService);
        const res = await client.listInstructorCourses({
          pageSize: 50,
          statusFilter,
        });
        if (!ignore) {
          setCourses(res.courses);
          setLoading(false);
        }
      } catch (err) {
        console.error("Failed to load courses for review:", err);
        if (!ignore) {
          toast.error("Không thể tải danh sách kiểm duyệt khóa học.");
          setLoading(false);
        }
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [activeTab, toast]);

  const handleApprove = async (courseId: string, title: string) => {
    try {
      setSubmitting(true);
      await reviewCourseMutation.mutateAsync({
        courseId,
        action: CourseReviewAction.APPROVE,
      });
      toast.success(`Đã phê duyệt và xuất bản khóa học "${title}" thành công!`);
      if (activeTab !== "ITEM_REVISIONS") {
        await fetchCourses(activeTab);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Phê duyệt khóa học thất bại.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectingCourseId || !rejectionReason.trim()) {
      toast.error("Vui lòng nhập lý do từ chối.");
      return;
    }
    try {
      setSubmitting(true);
      await reviewCourseMutation.mutateAsync({
        courseId: rejectingCourseId,
        action: CourseReviewAction.REJECT,
        rejectionReason: rejectionReason.trim(),
      });
      toast.success("Đã từ chối và phản hồi yêu cầu hoàn thiện lại khóa học.");
      setRejectingCourseId(null);
      setRejectionReason("");
      if (activeTab !== "ITEM_REVISIONS") {
        await fetchCourses(activeTab);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Từ chối khóa học thất bại.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground transition-colors">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8 pb-6 border-b border-border">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent text-accent-foreground border border-border text-xs font-semibold uppercase tracking-wider mb-2">
              {"Cổng Kiểm duyệt Khóa học"}
            </div>
            <h1 className="text-3xl font-extrabold text-foreground text-balance">
              {"Kiểm duyệt & Phê duyệt Phát hành Khóa học"}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {
                "Màn hình đánh giá nội dung bài giảng, trải nghiệm chế độ Xem trước và đưa ra quyết định Phê duyệt (Approve) hoặc Từ chối (Reject)."
              }
            </p>
          </div>

          <Link
            href="/admin"
            className="px-4 py-2.5 rounded-xl bg-card border border-border hover:bg-muted text-foreground font-semibold text-sm transition-colors"
          >
            {"Về Admin Dashboard"}
          </Link>
        </div>

        {/* Role Warning */}
        {isMounted && userRole && !isReviewer && (
          <div className="mb-6 p-4 rounded-2xl bg-warning/10 border border-warning/30 text-warning-text text-sm">
            <strong>{"Lưu ý Phân quyền:"}</strong>{" "}
            {
              "Bạn đang ở chế độ xem. Chỉ tài khoản Quản trị viên Tổ chức (Organization Admin) hoặc SUPER_ADMIN mới có quyền phê duyệt / từ chối phát hành khóa học."
            }
          </div>
        )}

        {/* Status Tabs */}
        <Tabs.Root
          value={activeTab}
          onValueChange={(val) => {
            if (val != null) {
              setActiveTab(
                val === "ITEM_REVISIONS" ? "ITEM_REVISIONS" : (Number(val) as CourseStatus),
              );
            }
          }}
          className="mb-6"
        >
          <Tabs.List className="flex-wrap pb-1">
            <Tabs.Tab value={CourseStatus.PENDING_REVIEW} className="whitespace-nowrap">
              {"Chờ kiểm duyệt"}
            </Tabs.Tab>
            <Tabs.Tab
              value="ITEM_REVISIONS"
              className="whitespace-nowrap flex items-center gap-1.5"
            >
              <span>{"Cập nhật học liệu"}</span>
              {pendingRevisionsCount > 0 && (
                <Badge variant="warning" size="counter">
                  {pendingRevisionsCount}
                </Badge>
              )}
            </Tabs.Tab>
            <Tabs.Tab value={CourseStatus.PUBLISHED} className="whitespace-nowrap">
              {"Đã xuất bản"}
            </Tabs.Tab>
            <Tabs.Tab value={CourseStatus.DRAFT} className="whitespace-nowrap">
              {"Bản nháp"}
            </Tabs.Tab>
            <Tabs.Tab value={CourseStatus.REJECTED} className="whitespace-nowrap">
              {"Từ chối"}
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.Root>

        {/* Content */}
        {activeTab === "ITEM_REVISIONS" ? (
          <PendingItemRevisionsPanel />
        ) : loading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground">
            <Progress.Circular size="sm" className="mr-3" />
            <span aria-live="polite">{"Đang tải danh sách khóa học…"}</span>
          </div>
        ) : courses.length === 0 ? (
          <Surface variant="low" shape="2xl" className="text-center py-16">
            <p className="text-muted-foreground text-sm">
              {"Không tìm thấy khóa học nào trong danh mục này."}
            </p>
          </Surface>
        ) : (
          <div className="space-y-4">
            {courses.map((course) => (
              <Surface
                key={course.id}
                variant="low"
                shape="2xl"
                className="p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-6"
              >
                <div className="space-y-2 max-w-2xl">
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-info/10 text-info border border-info/20">
                      {course.partnerName}
                    </span>
                    <span className="text-xs font-mono text-muted-foreground">
                      {course.weekModules.length} {"Tuần học"}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-xl text-foreground">{course.title}</h3>
                  <p className="text-xs text-muted-foreground min-w-0 line-clamp-2 leading-relaxed">
                    {course.description}
                  </p>
                  {course.instructorNames.length > 0 && (
                    <p className="text-xs font-medium text-muted-foreground">
                      {"Giảng viên phụ trách:"}{" "}
                      <strong className="text-foreground">
                        {course.instructorNames.join(", ")}
                      </strong>
                    </p>
                  )}
                  {course.rejectionReason && (
                    <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-destructive">
                      <strong>{"Ghi chú từ chối trước đó:"}</strong> {course.rejectionReason}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
                  <Chip
                    variant="assist"
                    leadingIcon={<Eye className="size-4" aria-hidden="true" />}
                    render={<Link href={`/courses/${course.id}`} target="_blank" />}
                  >
                    Xem trước (Chế độ Học viên)
                  </Chip>

                  {activeTab === CourseStatus.PENDING_REVIEW && (
                    <>
                      <Button
                        size="sm"
                        variant="outlined"
                        className="bg-destructive/10 text-destructive border-destructive/30 hover:bg-destructive/20"
                        onClick={() => setRejectingCourseId(course.id)}
                        disabled={submitting}
                      >
                        {"Từ chối (Reject)"}
                      </Button>

                      <Button
                        size="sm"
                        variant="filled"
                        onClick={() => handleApprove(course.id, course.title)}
                        disabled={submitting}
                      >
                        {"Phê duyệt & Phát hành"}
                      </Button>
                    </>
                  )}
                </div>
              </Surface>
            ))}
          </div>
        )}
      </main>

      {/* Reject Modal */}
      {rejectingCourseId && (
        <Dialog
          open={!!rejectingCourseId}
          onOpenChange={(open) => {
            if (!open) setRejectingCourseId(null);
          }}
        >
          <Dialog.Content size="md">
            <Dialog.Header>
              <Dialog.Icon
                icon={<XCircle className="size-6 text-destructive" aria-hidden="true" />}
              />
              <Dialog.Title>{"Từ chối Phê duyệt Khóa học"}</Dialog.Title>
            </Dialog.Header>
            <div className="space-y-4 pt-2">
              <p className="text-xs text-muted-foreground">
                {
                  "Vui lòng nhập chi tiết lý do từ chối hoặc các góp ý chỉnh sửa để Giảng viên hoàn thiện bài giảng."
                }
              </p>
              <div>
                <label className="block text-xs font-bold mb-1 text-foreground">
                  {"Lý do từ chối / Feedback Log *"}
                </label>
                <Textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  rows={4}
                  placeholder="Ví dụ: Bài giảng tuần 2 thiếu phụ đề VTT, bài kiểm tra graded quiz chưa được chọn ma trận…"
                />
              </div>
            </div>
            <Dialog.Footer className="mt-4">
              <Button
                type="button"
                variant="text"
                size="sm"
                onClick={() => setRejectingCourseId(null)}
              >
                {"Hủy"}
              </Button>
              <Button
                type="button"
                variant="filled"
                className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
                size="sm"
                onClick={handleConfirmReject}
                disabled={submitting || !rejectionReason.trim()}
              >
                <span aria-live="polite">{submitting ? "Đang xử lý…" : "Xác nhận Từ chối"}</span>
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog>
      )}
    </div>
  );
}
