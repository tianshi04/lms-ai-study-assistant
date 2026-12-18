"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { getRpcClient } from "@/lib/connect_client";
import { ConnectError, Code } from "@connectrpc/connect";
import {
  CertificateService,
  type FinancialAidApplication,
} from "@/gen/certificate/v1/certificate_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import { useCoursesQuery, useMyOrganizationsQuery } from "@/lib/query_hooks";
import { isOrgCourseCreator } from "@/lib/org_permissions";
import { Check, X, AlertTriangle, FileText, CircleDollarSign } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Surface } from "@/components/ui/Surface";
import { Progress } from "@/components/ui/Progress";
import { EmptyState } from "@/components/ui/EmptyState";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/Toast";
import { usePageAction } from "@/lib/ai_page_actions";

const emptySubscribe = () => () => {};

export default function InstructorFinancialAidPage() {
  const pathname = usePathname();
  const isAdminContext = Boolean(pathname?.startsWith("/admin"));
  const { isAuthenticated, isStaff } = useAuth();
  const { data: myOrgs = [], isLoading: orgsLoading } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isStaff,
  });
  const isInstructorOrAdmin = isStaff || isOrgCourseCreator(myOrgs);
  const { data: courses = [] } = useCoursesQuery();
  const toast = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const [applications, setApplications] = useState<FinancialAidApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"ALL" | "PENDING" | "APPROVED" | "REJECTED">(
    "PENDING",
  );

  usePageAction({
    id: "switch-financial-aid-tab",
    label: "Chuyển tab lọc đơn Hỗ trợ tài chính",
    policy: "auto",
    paramsHint: "ALL | PENDING | APPROVED | REJECTED",
    run: (value) => {
      const raw = (value ?? "").trim().toUpperCase();
      if (raw === "PENDING" || raw.includes("CHỜ")) {
        setActiveTab("PENDING");
        return "Đã lọc đơn Hỗ trợ tài chính đang chờ duyệt.";
      }
      if (raw === "APPROVED" || raw.includes("DUYỆT")) {
        setActiveTab("APPROVED");
        return "Đã lọc đơn Hỗ trợ tài chính đã duyệt.";
      }
      if (raw === "REJECTED" || raw.includes("TỪ CHỐI")) {
        setActiveTab("REJECTED");
        return "Đã lọc đơn Hỗ trợ tài chính bị từ chối.";
      }
      setActiveTab("ALL");
      return "Đã hiển thị tất cả đơn Hỗ trợ tài chính.";
    },
  });
  const [processingId, setProcessingId] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;

    if (!isMounted || (!isStaff && orgsLoading)) return;

    async function fetchApplications() {
      if (!isInstructorOrAdmin) {
        if (!ignore) setLoading(false);
        return;
      }

      try {
        const client = getRpcClient(CertificateService);
        const res = await client.listFinancialAidApplications({
          status: activeTab === "ALL" ? "" : activeTab,
        });
        if (!ignore) {
          setApplications(res.applications);
        }
      } catch (err: unknown) {
        if (!ignore) {
          if (err instanceof ConnectError && err.code === Code.PermissionDenied) {
            toastRef.current.error(
              err.rawMessage ||
                "Chỉ Giảng viên hoặc Quản trị viên mới có quyền xem danh sách đơn Hỗ trợ tài chính.",
            );
          } else {
            console.error("Failed to load financial aid applications:", err);
          }
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    fetchApplications();

    return () => {
      ignore = true;
    };
  }, [activeTab, isMounted, isStaff, orgsLoading, isInstructorOrAdmin]);

  const handleReview = async (appId: string, isApproved: boolean) => {
    setProcessingId(appId);

    try {
      const client = getRpcClient(CertificateService);
      const res = await client.reviewFinancialAidApplication({
        applicationId: appId,
        isApproved,
      });

      if (res.application) {
        setApplications((prev) =>
          prev.map((item) => (item.id === appId ? res.application! : item)),
        );
        toast.success(
          isApproved ? "Đã phê duyệt đơn Hỗ trợ tài chính!" : "Đã từ chối đơn Hỗ trợ tài chính.",
        );
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Đã xảy ra lỗi khi duyệt đơn.";
      toast.error(errMsg);
    } finally {
      setProcessingId(null);
    }
  };

  const filteredApps = applications.filter((app) => {
    if (activeTab === "ALL") return true;
    if (activeTab === "APPROVED") {
      return app.status === "APPROVED" || app.status === "AUTO_APPROVED";
    }
    return app.status === activeTab;
  });

  const formatViDate = (iso?: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };

  return (
    <div className="bg-background text-foreground flex flex-col transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
        {/* Compact Studio / Admin Header */}
        <div className="bg-card border border-border rounded-2xl px-5 py-4 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <CircleDollarSign className="size-5 text-primary shrink-0" aria-hidden="true" />
              <h1 className="text-xl font-black tracking-tight text-foreground">
                Xét duyệt Đơn Hỗ trợ Tài chính
              </h1>
              <Badge variant="muted" size="sm">
                {isAdminContext ? "Toàn hệ thống" : "Khóa học phụ trách"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground max-w-2xl">
              Thẩm định các bài luận xin học bổng 150 từ của học viên. Phê duyệt hoặc từ chối để cấp
              quyền truy cập khóa học trả phí.
            </p>
          </div>
        </div>

        {/* Role Access Guard Alert */}
        {isMounted && (isStaff || !orgsLoading) && !isInstructorOrAdmin && (
          <div className="p-5 rounded-2xl bg-warning/10 border border-warning/30 text-warning-text">
            <h2 className="font-bold text-sm flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              Quyền truy cập bị hạn chế
            </h2>
            <p className="text-xs mt-1">
              Bạn đang sử dụng tài khoản Học viên. Vui lòng đăng nhập với tài khoản Giảng viên hoặc
              Quản trị viên để thực hiện xét duyệt đơn.
            </p>
          </div>
        )}

        {/* Filter Chips */}
        <div className="bg-card p-3.5 rounded-2xl border border-border shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: "Tất cả đơn", value: "ALL" as const },
              { label: "Chờ xét duyệt", value: "PENDING" as const },
              { label: "Đã phê duyệt", value: "APPROVED" as const },
              { label: "Đã từ chối", value: "REJECTED" as const },
            ].map((tab) => (
              <Chip
                key={tab.value}
                variant="filter"
                selected={activeTab === tab.value}
                onClick={() => setActiveTab(tab.value)}
                className="text-xs font-bold"
              >
                {tab.label}
              </Chip>
            ))}
          </div>

          <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
            Hiển thị: <strong className="text-foreground">{filteredApps.length}</strong> đơn
          </span>
        </div>

        {/* Application Cards List */}
        {loading ? (
          <div className="py-16 text-center space-y-3 flex flex-col items-center justify-center">
            <Progress.Circular size="md" className="mx-auto" />
            <p aria-live="polite" className="text-sm font-medium text-muted-foreground">
              Đang tải danh sách đơn Hỗ trợ tài chính…
            </p>
          </div>
        ) : filteredApps.length === 0 ? (
          <EmptyState
            icon={<FileText className="size-6 text-muted-foreground" aria-hidden="true" />}
            title="Không có đơn nộp nào trong danh mục này"
            description="Các đơn Hỗ trợ tài chính mới từ học viên sẽ xuất hiện tại đây."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {filteredApps.map((app) => (
              <Surface
                key={app.id}
                variant="low"
                shape="2xl"
                className="p-6 space-y-4 text-foreground"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-muted-foreground">
                        Khóa học:{" "}
                        <span className="font-bold text-foreground">
                          {courses.find((c) => c.id === app.courseId)?.title || app.courseId}
                        </span>
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Mã học viên: <span className="font-mono text-foreground">{app.userId}</span>
                      {app.createdAt && <span>{` · Nộp ngày ${formatViDate(app.createdAt)}`}</span>}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {app.status === "PENDING" && (
                      <Badge variant="warning" className="gap-1.5">
                        <span className="size-2 rounded-full bg-warning animate-pulse" />
                        Chờ duyệt ({app.reviewDeadlineDaysLeft} ngày còn lại)
                      </Badge>
                    )}
                    {(app.status === "APPROVED" || app.status === "AUTO_APPROVED") && (
                      <Badge variant="success" className="gap-1.5">
                        <span className="size-2 rounded-full bg-success" />
                        {app.status === "AUTO_APPROVED" ? "Tự động duyệt" : "Đã phê duyệt"}
                        {app.expiresAt ? ` · Hạn ${formatViDate(app.expiresAt)}` : " · 180 ngày"}
                      </Badge>
                    )}
                    {app.status === "REJECTED" && (
                      <Badge variant="error" className="gap-1.5">
                        <span className="size-2 rounded-full bg-destructive" />
                        Đã từ chối
                        {app.rejectedAt ? ` (${formatViDate(app.rejectedAt)} · Chờ 14 ngày)` : ""}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Essay Content Section */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Bài luận xin học bổng (tối thiểu 150 từ)
                  </h3>
                  <div className="p-4 rounded-xl bg-muted/40 border border-border text-sm text-foreground leading-relaxed font-sans whitespace-pre-wrap">
                    {app.essay150Words}
                  </div>
                </div>

                {/* Action Buttons for Pending Applications */}
                {app.status === "PENDING" && isInstructorOrAdmin && (
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <Button
                      type="button"
                      variant="outlined"
                      size="sm"
                      onClick={() => handleReview(app.id, false)}
                      disabled={processingId === app.id}
                      className="text-xs font-bold text-destructive bg-destructive/10 border-destructive/30 hover:bg-destructive/20"
                    >
                      <X aria-hidden="true" className="size-4" />
                      <span>{"Từ chối đơn"}</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleReview(app.id, true)}
                      disabled={processingId === app.id}
                      className="text-xs font-bold text-primary-foreground bg-primary hover:bg-primary-hover shadow-sm"
                    >
                      <Check aria-hidden="true" className="size-4" />
                      <span>{"Phê duyệt đơn"}</span>
                    </Button>
                  </div>
                )}
              </Surface>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
