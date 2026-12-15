"use client";

import { useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  FileText,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Clock,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { getRpcClient } from "@/lib/connect_client";
import {
  CertificateService,
  type FinancialAidApplication,
} from "@/gen/certificate/v1/certificate_pb";
import { CatalogService, type Course } from "@/gen/catalog/v1/catalog_pb";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/Toast";
import { Dialog } from "@/components/ui/Dialog";
import { Button, ButtonPrimitive } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { Textarea } from "@/components/ui/Textarea";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";

type AidFilter = "ALL" | "PENDING" | "APPROVED" | "INACTIVE";

function formatViDate(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getValidityInfo(app: FinancialAidApplication) {
  const isApproved = app.status === "APPROVED" || app.status === "AUTO_APPROVED";
  if (!isApproved || !app.expiresAt) return { isExpired: false, expiresLabel: "" };
  const expDate = new Date(app.expiresAt);
  if (Number.isNaN(expDate.getTime())) return { isExpired: false, expiresLabel: "" };
  return {
    isExpired: Date.now() > expDate.getTime(),
    expiresLabel: formatViDate(app.expiresAt),
  };
}

function getCooldownInfo(app: FinancialAidApplication) {
  if (app.status !== "REJECTED" || !app.rejectedAt) {
    return { inCooldown: false, remainingDays: 0, availableDateLabel: "" };
  }
  const rejDate = new Date(app.rejectedAt);
  if (Number.isNaN(rejDate.getTime())) {
    return { inCooldown: false, remainingDays: 0, availableDateLabel: "" };
  }
  const unlockMs = rejDate.getTime() + 14 * 86400 * 1000;
  const diffMs = unlockMs - Date.now();
  if (diffMs <= 0) {
    return { inCooldown: false, remainingDays: 0, availableDateLabel: "" };
  }
  return {
    inCooldown: true,
    remainingDays: Math.max(1, Math.ceil(diffMs / (86400 * 1000))),
    availableDateLabel: formatViDate(new Date(unlockMs).toISOString()),
  };
}

function FinancialAidContent() {
  const searchParams = useSearchParams();
  const initialCourseId = searchParams.get("courseId") || "";

  const [courses, setCourses] = useState<Course[]>([]);
  const [myApps, setMyApps] = useState<FinancialAidApplication[]>([]);
  const [activeFilter, setActiveFilter] = useState<AidFilter>("ALL");
  const [selectedApp, setSelectedApp] = useState<FinancialAidApplication | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Application Form State (triggered when coming from Course Detail page)
  const [selectedCourseId, setSelectedCourseId] = useState(initialCourseId);
  const [essay, setEssay] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isReApplying, setIsReApplying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const toast = useToast();

  const wordCount = essay.trim() === "" ? 0 : essay.trim().split(/\s+/).length;
  const uniqueWordCount = new Set(
    essay
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/^[.,!?;:"'()[\]{}]+|[.,!?;:"'()[\]{}]+$/g, "").toLowerCase())
      .filter((w) => w.length >= 2),
  ).size;
  const isEnoughWords = wordCount >= 150 && uniqueWordCount >= 40;

  // Load Course List & User's Financial Aid Applications
  useEffect(() => {
    let ignore = false;
    async function loadData() {
      setLoading(true);
      try {
        const catalogClient = getRpcClient(CatalogService);
        const certClient = getRpcClient(CertificateService);

        const [courseRes, myAppRes] = await Promise.all([
          catalogClient.listCourses({ pageSize: 50 }),
          certClient.listMyFinancialAids({}),
        ]);

        if (!ignore) {
          setCourses(courseRes.courses);
          setMyApps(myAppRes.applications);

          // If navigated directly from Course Detail page via ?courseId=...
          if (initialCourseId) {
            setSelectedCourseId(initialCourseId);
            const found = myAppRes.applications.find((a) => a.courseId === initialCourseId);
            if (found) {
              setSelectedApp(found);
            } else {
              setShowCreateModal(true);
            }
          }
        }
      } catch (err) {
        console.error("Lỗi tải dữ liệu hỗ trợ tài chính:", err);
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    loadData();
    return () => {
      ignore = true;
    };
  }, [initialCourseId]);

  const refreshMyApps = async () => {
    setRefreshing(true);
    try {
      const certClient = getRpcClient(CertificateService);
      const res = await certClient.listMyFinancialAids({});
      setMyApps(res.applications);
    } catch (err) {
      console.error("Failed to refresh applications:", err);
      toast.error("Không thể tải lại danh sách đơn hỗ trợ tài chính.");
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEnoughWords) {
      toast.error("Bài luận cần tối thiểu 150 từ và ít nhất 40 từ khác nhau trước khi gửi duyệt.");
      return;
    }

    setSubmitting(true);

    try {
      const client = getRpcClient(CertificateService);
      const res = await client.applyFinancialAid({
        courseId: selectedCourseId,
        essay150Words: essay,
      });

      if (res.application) {
        toast.success("Đơn xin hỗ trợ tài chính đã được gửi thành công.");
        setShowCreateModal(false);
        setIsReApplying(false);
        setEssay("");
        setSelectedApp(res.application);
        await refreshMyApps();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Gửi đơn thất bại. Vui lòng thử lại.";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const courseById = useMemo(() => {
    const map = new Map<string, Course>();
    for (const c of courses) {
      map.set(c.id, c);
    }
    return map;
  }, [courses]);

  const summary = useMemo(() => {
    let pending = 0;
    let approvedActive = 0;
    let inactive = 0;
    for (const app of myApps) {
      if (app.status === "PENDING") {
        pending += 1;
      } else if (app.status === "APPROVED" || app.status === "AUTO_APPROVED") {
        if (getValidityInfo(app).isExpired) {
          inactive += 1;
        } else {
          approvedActive += 1;
        }
      } else {
        inactive += 1;
      }
    }
    return { total: myApps.length, pending, approvedActive, inactive };
  }, [myApps]);

  const filteredApps = useMemo(() => {
    if (activeFilter === "ALL") return myApps;
    return myApps.filter((app) => {
      if (activeFilter === "PENDING") return app.status === "PENDING";
      if (activeFilter === "APPROVED") {
        return (
          (app.status === "APPROVED" || app.status === "AUTO_APPROVED") &&
          !getValidityInfo(app).isExpired
        );
      }
      return (
        app.status === "REJECTED" ||
        ((app.status === "APPROVED" || app.status === "AUTO_APPROVED") &&
          getValidityInfo(app).isExpired)
      );
    });
  }, [myApps, activeFilter]);

  const selectedCourse = courseById.get(selectedCourseId);

  return (
    <div className="space-y-5">
      {/* Unified Summary KPI Strip */}
      <dl className="bg-card rounded-2xl border border-border/80 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
        <div className="px-5 py-3.5 space-y-1">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <FileText className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
            <span>Tổng số đơn</span>
          </dt>
          <dd className="text-2xl font-bold text-foreground tabular-nums">{summary.total}</dd>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Clock className="size-3.5 text-warning-text shrink-0" aria-hidden="true" />
            <span>Đang chờ duyệt</span>
          </dt>
          <dd className="flex items-baseline gap-1.5">
            <span
              className={cn(
                "text-2xl font-bold tabular-nums",
                summary.pending > 0 ? "text-warning-text" : "text-foreground",
              )}
            >
              {summary.pending}
            </span>
            <span className="text-xs text-muted-foreground">đơn</span>
          </dd>
        </div>

        <div className="px-5 py-3.5 space-y-1">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CheckCircle2 className="size-3.5 text-success shrink-0" aria-hidden="true" />
            <span>Đang hưởng học bổng</span>
          </dt>
          <dd className="flex items-baseline gap-1.5">
            <span
              className={cn(
                "text-2xl font-bold tabular-nums",
                summary.approvedActive > 0 ? "text-success" : "text-foreground",
              )}
            >
              {summary.approvedActive}
            </span>
            <span className="text-xs text-muted-foreground">khóa học</span>
          </dd>
        </div>
      </dl>

      {/* Unified Applications Section */}
      <section className="bg-card rounded-2xl border border-border/80 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/70 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap md:flex-nowrap items-center gap-1.5">
            {[
              { value: "ALL" as const, label: `Tất cả (${summary.total})` },
              { value: "PENDING" as const, label: `Chờ duyệt (${summary.pending})` },
              { value: "APPROVED" as const, label: `Đã duyệt (${summary.approvedActive})` },
              {
                value: "INACTIVE" as const,
                label: `Chưa duyệt / Hết hạn (${summary.inactive})`,
              },
            ].map((chip) => (
              <Chip
                key={chip.value}
                variant="filter"
                selected={activeFilter === chip.value}
                onClick={() => setActiveFilter(chip.value)}
                className="shrink-0"
              >
                {chip.label}
              </Chip>
            ))}
          </div>

          <Button
            type="button"
            variant="outlined"
            size="xs"
            onClick={refreshMyApps}
            disabled={refreshing || loading}
            className="shrink-0 self-start lg:self-auto"
          >
            <RefreshCw
              className={cn("size-3.5 text-muted-foreground", refreshing && "animate-spin")}
              aria-hidden="true"
            />
            <span>{refreshing ? "Đang tải lại…" : "Tải lại trạng thái"}</span>
          </Button>
        </div>

        {loading ? (
          <div className="p-5 space-y-3" aria-live="polite" aria-busy="true">
            {[1, 2, 3].map((i) => (
              <div key={i} className="bg-muted/50 rounded-xl h-20 animate-pulse" />
            ))}
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<FileText className="size-6 text-muted-foreground" aria-hidden="true" />}
              title={
                activeFilter === "ALL"
                  ? "Chưa có đơn xin hỗ trợ tài chính"
                  : "Không có đơn phù hợp bộ lọc"
              }
              description={
                activeFilter === "ALL"
                  ? "Để xin học bổng cho một khóa học, hãy mở trang chi tiết khóa học đó và chọn mục Hỗ trợ tài chính."
                  : "Không tìm thấy đơn xin hỗ trợ tài chính nào ở trạng thái đang chọn."
              }
              action={
                activeFilter === "ALL" ? (
                  <Button variant="tonal" size="sm" render={<Link href="/courses" />}>
                    <span>Khám phá khóa học</span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {filteredApps.map((app) => {
              const matchedCourse = courseById.get(app.courseId);
              const courseTitle = matchedCourse ? matchedCourse.title : app.courseId;
              const partnerName = matchedCourse ? matchedCourse.partnerName : "LMS AI Platform";
              const createdLabel = formatViDate(app.createdAt);

              return (
                <ButtonPrimitive
                  type="button"
                  key={app.id}
                  onClick={() => setSelectedApp(app)}
                  className="w-full px-5 py-4 text-left flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-muted/40 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-mono font-medium text-foreground tabular-nums">
                        #{app.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{partnerName}</span>
                      {createdLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">Nộp {createdLabel}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-sm font-semibold text-foreground line-clamp-1">
                      {courseTitle}
                    </h2>
                    <p className="text-xs text-muted-foreground line-clamp-1">
                      {app.essay150Words}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {app.status === "PENDING" && (
                      <Badge variant="warning" size="sm">
                        {`Chờ duyệt · còn ${app.reviewDeadlineDaysLeft} ngày`}
                      </Badge>
                    )}

                    {(app.status === "APPROVED" || app.status === "AUTO_APPROVED") &&
                      (() => {
                        const { isExpired, expiresLabel } = getValidityInfo(app);
                        return (
                          <Badge variant={isExpired ? "warning" : "success"} size="sm">
                            {isExpired
                              ? `Hết hạn ${expiresLabel}`
                              : expiresLabel
                                ? `Đã duyệt · đến ${expiresLabel}`
                                : "Đã duyệt (180 ngày)"}
                          </Badge>
                        );
                      })()}

                    {app.status === "REJECTED" &&
                      (() => {
                        const { inCooldown, remainingDays } = getCooldownInfo(app);
                        return (
                          <Badge variant="destructive" size="sm">
                            {inCooldown
                              ? `Chưa duyệt · chờ ${remainingDays} ngày`
                              : "Chưa được duyệt"}
                          </Badge>
                        );
                      })()}
                  </div>
                </ButtonPrimitive>
              );
            })}
          </div>
        )}
      </section>

      {/* Selected Application Detail Modal */}
      {selectedApp && (
        <Dialog.Root
          open={!!selectedApp}
          onOpenChange={(open) => {
            if (!open) setSelectedApp(null);
          }}
        >
          <Dialog.Content size="lg">
            <Dialog.Header>
              <Dialog.Title>Chi tiết đơn hỗ trợ tài chính</Dialog.Title>
            </Dialog.Header>
            <div className="space-y-5 pt-2">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border/70">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-mono text-muted-foreground tabular-nums">
                    Mã đơn #{selectedApp.id}
                  </p>
                  <h3 className="text-base font-bold text-foreground">
                    {courseById.get(selectedApp.courseId)?.title || selectedApp.courseId}
                  </h3>
                </div>

                {selectedApp.status === "PENDING" && (
                  <Badge variant="warning" size="sm">
                    Đang xét duyệt
                  </Badge>
                )}
                {(selectedApp.status === "APPROVED" || selectedApp.status === "AUTO_APPROVED") && (
                  <Badge
                    variant={getValidityInfo(selectedApp).isExpired ? "warning" : "success"}
                    size="sm"
                  >
                    {getValidityInfo(selectedApp).isExpired
                      ? "Đã hết hạn (180 ngày)"
                      : selectedApp.status === "AUTO_APPROVED"
                        ? "Tự động phê duyệt"
                        : "Đã phê duyệt"}
                  </Badge>
                )}
                {selectedApp.status === "REJECTED" && (
                  <Badge variant="destructive" size="sm">
                    Chưa được duyệt
                  </Badge>
                )}
              </div>

              {selectedApp.status === "PENDING" && (
                <div className="p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-warning text-xs space-y-1">
                  <p className="font-semibold text-foreground flex items-center gap-1.5">
                    <Clock className="size-4 text-warning-text shrink-0" aria-hidden="true" />
                    <span>Thời gian thẩm định dự kiến</span>
                  </p>
                  <p className="text-muted-foreground leading-relaxed">
                    Giảng viên hoặc quản trị viên có tối đa 15 ngày để duyệt đơn. Còn lại{" "}
                    <strong className="font-semibold text-foreground tabular-nums">
                      {selectedApp.reviewDeadlineDaysLeft} ngày
                    </strong>
                    {selectedApp.createdAt
                      ? ` (nộp ngày ${formatViDate(selectedApp.createdAt)})`
                      : ""}
                    .
                  </p>
                </div>
              )}

              {(selectedApp.status === "APPROVED" || selectedApp.status === "AUTO_APPROVED") &&
                (() => {
                  const { isExpired, expiresLabel } = getValidityInfo(selectedApp);
                  return (
                    <div
                      className={cn(
                        "p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 text-xs space-y-1",
                        isExpired ? "border-s-warning" : "border-s-success",
                      )}
                    >
                      <p className="font-semibold text-foreground flex items-center gap-1.5">
                        {isExpired ? (
                          <CalendarClock
                            aria-hidden="true"
                            className="size-4 text-warning-text shrink-0"
                          />
                        ) : (
                          <CheckCircle2
                            aria-hidden="true"
                            className="size-4 text-success shrink-0"
                          />
                        )}
                        <span>
                          {isExpired
                            ? "Đơn hỗ trợ tài chính đã hết hiệu lực 180 ngày"
                            : "Đơn đã được phê duyệt"}
                        </span>
                      </p>
                      <p className="text-muted-foreground leading-relaxed">
                        {isExpired
                          ? `Hiệu lực học bổng kết thúc vào ngày ${expiresLabel}. Tiến độ học tập của bạn vẫn được giữ nguyên — bạn có thể nộp lại đơn mới để tiếp tục học đầy đủ.`
                          : expiresLabel
                            ? `Tài khoản của bạn đã được mở quyền học đầy đủ và cấp chứng chỉ cho khóa học này trong 180 ngày (đến ${expiresLabel}).`
                            : "Tài khoản của bạn đã được mở quyền học đầy đủ và cấp chứng chỉ cho khóa học này trong thời hạn 180 ngày."}
                      </p>
                    </div>
                  );
                })()}

              {selectedApp.status === "REJECTED" &&
                (() => {
                  const { inCooldown, remainingDays, availableDateLabel } =
                    getCooldownInfo(selectedApp);
                  return (
                    <div className="p-3.5 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-destructive text-xs space-y-1">
                      <p className="font-semibold text-foreground flex items-center gap-1.5">
                        <AlertCircle
                          aria-hidden="true"
                          className="size-4 text-destructive shrink-0"
                        />
                        <span>Đơn chưa được duyệt</span>
                      </p>
                      <p className="text-muted-foreground leading-relaxed">
                        {inCooldown
                          ? `Theo quy định thời gian chờ 14 ngày, bạn cần đợi thêm ${remainingDays} ngày (từ ngày ${availableDateLabel}) trước khi nộp lại bài luận mới.`
                          : "Bạn có thể chỉnh sửa và nộp lại bài luận mới (tối thiểu 150 từ và 40 từ khác nhau) để ban quản trị xem xét lại."}
                      </p>
                    </div>
                  );
                })()}

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground">Bài luận đã gửi</p>
                <div className="p-4 rounded-xl bg-muted/40 border border-border/80 text-xs text-foreground leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">
                  {selectedApp.essay150Words}
                </div>
              </div>

              <Dialog.Footer className="pt-4 border-t border-border/70 flex items-center justify-between gap-3">
                {(selectedApp.status === "REJECTED" || getValidityInfo(selectedApp).isExpired) &&
                  (() => {
                    const { inCooldown, remainingDays } = getCooldownInfo(selectedApp);
                    return (
                      <Button
                        type="button"
                        variant="outlined"
                        size="sm"
                        disabled={inCooldown}
                        onClick={() => {
                          setSelectedCourseId(selectedApp.courseId);
                          setSelectedApp(null);
                          setIsReApplying(true);
                          setShowCreateModal(true);
                        }}
                      >
                        {inCooldown ? `Nộp lại sau ${remainingDays} ngày` : "Nộp lại bài luận mới"}
                      </Button>
                    );
                  })()}

                <Button
                  variant="filled"
                  size="sm"
                  render={<Link href={`/courses/${selectedApp.courseId}`} />}
                  className="ml-auto"
                >
                  <span>Vào khóa học</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              </Dialog.Footer>
            </div>
          </Dialog.Content>
        </Dialog.Root>
      )}

      {/* Create / Re-apply Modal (opened from Course Detail ?courseId=... or re-apply action) */}
      {showCreateModal && (
        <Dialog.Root
          open={showCreateModal}
          onOpenChange={(open) => {
            setShowCreateModal(open);
            if (!open) setIsReApplying(false);
          }}
        >
          <Dialog.Content size="lg">
            <Dialog.Header>
              <Dialog.Title>
                {isReApplying ? "Nộp lại đơn hỗ trợ tài chính" : "Soạn đơn xin hỗ trợ tài chính"}
              </Dialog.Title>
            </Dialog.Header>
            <form onSubmit={handleSubmit} className="space-y-5 pt-2">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-foreground">
                  Khóa học đăng ký hỗ trợ tài chính
                </p>
                <div className="px-3.5 py-2.5 rounded-xl border border-border bg-muted/40 font-semibold text-foreground text-sm">
                  {selectedCourse ? selectedCourse.title : selectedCourseId}
                </div>

                {selectedCourse && selectedCourse.financialAidEnabled === false && (
                  <div className="p-3 rounded-xl bg-surface-container-low border border-border border-s-2 border-s-destructive text-xs text-foreground flex items-start gap-2.5">
                    <AlertTriangle
                      aria-hidden="true"
                      className="size-4 text-destructive shrink-0 mt-0.5"
                    />
                    <span>Khóa học này hiện không mở chương trình hỗ trợ tài chính.</span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="financialAidEssay"
                    className="text-xs font-semibold text-foreground"
                  >
                    Bài luận hoàn cảnh và mục tiêu học tập
                  </label>
                  <Badge variant={isEnoughWords ? "success" : "muted"} size="sm">
                    <span className="tabular-nums">{wordCount} / 150 từ</span>
                  </Badge>
                </div>
                <Textarea
                  id="financialAidEssay"
                  rows={8}
                  value={essay}
                  onChange={(e) => setEssay(e.target.value)}
                  placeholder="Trình bày hoàn cảnh hiện tại và lý do khóa học này giúp ích cho mục tiêu học tập, nghề nghiệp của bạn…"
                  required
                />
                <div className="space-y-1.5">
                  <Progress.Linear value={Math.min(100, (wordCount / 150) * 100)} />
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Yêu cầu tối thiểu 150 từ và 40 từ khác nhau (hiện có {wordCount} từ,{" "}
                    {uniqueWordCount} từ khác nhau).
                  </p>
                </div>
              </div>

              <Dialog.Footer className="pt-4 flex justify-end gap-2.5 border-t border-border/70">
                <Button
                  type="button"
                  variant="text"
                  size="sm"
                  onClick={() => {
                    setShowCreateModal(false);
                    setIsReApplying(false);
                  }}
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  variant="filled"
                  size="sm"
                  disabled={
                    submitting || !isEnoughWords || selectedCourse?.financialAidEnabled === false
                  }
                >
                  {submitting
                    ? "Đang gửi đơn…"
                    : selectedCourse?.financialAidEnabled === false
                      ? "Khóa học không hỗ trợ học bổng"
                      : "Gửi đơn hỗ trợ"}
                </Button>
              </Dialog.Footer>
            </form>
          </Dialog.Content>
        </Dialog.Root>
      )}
    </div>
  );
}

export default function FinancialAidTab() {
  return (
    <Suspense
      fallback={
        <div className="bg-card border border-border/80 rounded-2xl p-12 animate-pulse h-64" />
      }
    >
      <FinancialAidContent />
    </Suspense>
  );
}
