"use client";

import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  CircleAlert,
  CircleDollarSign,
  Clock,
  List,
  Mail,
  Megaphone,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { useAdminAssessmentAlertsQuery } from "@/lib/queries/useAssessmentQueries";
import { useAdminCatalogStatsQuery } from "@/lib/queries/useCatalogQueries";
import { useAdminCertificateStatsQuery } from "@/lib/queries/useCertificateQueries";
import { useAdminIdentityStatsQuery } from "@/lib/queries/useIdentityQueries";
import { useAdminLearningStatsQuery } from "@/lib/queries/useLearningQueries";
import { useSystemAnnouncementsQuery } from "@/lib/queries/useNotificationQueries";
import { usePartnersQuery } from "@/lib/queries/usePartnerQueries";
import { useAdminPaymentStatsQuery } from "@/lib/queries/usePaymentQueries";
import { AdminOverviewCards } from "./admin/AdminOverviewCards";
import { formatNumber } from "./admin/formatters";

function formatCornerBadgeCount(count: number): string {
  return count > 99 ? "99+" : String(count);
}

interface PendingShortcut {
  href: string;
  label: string;
  count: number;
}

interface QuickActionProps {
  href: string;
  icon: LucideIcon;
  iconClassName: string;
  title: string;
  description: string;
  /** Count shown as a badge; `undefined` hides the badge unless `isLoadingCount` is true. */
  count?: number;
  /** Shows a loading skeleton pill only while an async count query is pending. */
  isLoadingCount?: boolean;
  /** Highlights the badge when the count represents work waiting for the admin. */
  isPendingQueue?: boolean;
}

function QuickAction({
  href,
  icon: Icon,
  iconClassName,
  title,
  description,
  count,
  isLoadingCount = false,
  isPendingQueue = false,
}: QuickActionProps) {
  const hasPending = isPendingQueue && (count ?? 0) > 0;
  return (
    <Link
      href={href}
      className="p-5 rounded-2xl bg-card border border-border hover:border-primary/50 shadow-sm transition-colors group flex items-center gap-4"
    >
      <div
        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconClassName}`}
      >
        <Icon aria-hidden="true" className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-bold text-xs text-foreground group-hover:text-primary transition-colors truncate">
          {title}
        </h3>
        <p className="text-xs leading-4 text-muted-foreground line-clamp-2 min-h-8">
          {description}
        </p>
      </div>
      {count !== undefined ? (
        <span
          role="status"
          className={`min-w-7 h-5 px-2 rounded-full text-xs font-black font-mono shrink-0 inline-flex items-center justify-center transition duration-300 ease-out animate-fade-in ${
            hasPending ? "bg-warning text-warning-foreground" : "bg-muted text-muted-foreground"
          }`}
          aria-label={isPendingQueue ? `${count} mục đang chờ xử lý` : `${count} mục`}
        >
          {formatNumber(count)}
        </span>
      ) : isLoadingCount ? (
        <span
          aria-hidden="true"
          className="min-w-7 h-5 rounded-full bg-muted/60 animate-pulse shrink-0"
        />
      ) : null}
    </Link>
  );
}

export function AdminDashboard({ userName }: { userName: string }) {
  const { isAuthenticated, isSuperAdmin } = useAuth();
  const identityQuery = useAdminIdentityStatsQuery();
  const catalogQuery = useAdminCatalogStatsQuery();
  const learningQuery = useAdminLearningStatsQuery();
  const paymentQuery = useAdminPaymentStatsQuery();
  const certificateQuery = useAdminCertificateStatsQuery();
  const assessmentQuery = useAdminAssessmentAlertsQuery();
  const partnersQuery = usePartnersQuery({
    enabled: isAuthenticated && isSuperAdmin,
    staleTime: 60 * 1000,
  });
  const announcementsQuery = useSystemAnnouncementsQuery(1, 1);

  const summaryQueries = [
    identityQuery,
    catalogQuery,
    learningQuery,
    paymentQuery,
    certificateQuery,
    assessmentQuery,
    partnersQuery,
  ];
  const failedQuery = summaryQueries.find((q) => q.isError);
  const refetchFailed = () => {
    for (const q of summaryQueries) {
      if (q.isError) void q.refetch();
    }
  };

  const pendingInstructorApplications = identityQuery.data?.pendingInstructorApplications ?? 0;
  const pendingCourseReviewsCount = catalogQuery.data
    ? (catalogQuery.data.pendingReviewCourses ?? 0) + (catalogQuery.data.pendingItemRevisions ?? 0)
    : undefined;
  const pendingReviewCourses = pendingCourseReviewsCount ?? 0;
  const pendingFinancialAids = certificateQuery.data?.pendingFinancialAids ?? 0;
  const qualityAlertTotal =
    (assessmentQuery.data?.totalCount ?? 0) + (catalogQuery.data?.lowReviewTotal ?? 0);

  const totalActionablePending =
    pendingInstructorApplications + pendingReviewCourses + pendingFinancialAids + qualityAlertTotal;

  const pendingShortcuts: PendingShortcut[] = [
    {
      href: "/admin/reviews/instructors",
      label: "Đơn Giảng viên",
      count: pendingInstructorApplications,
    },
    {
      href: "/admin/reviews/courses",
      label: "Khóa học chờ duyệt",
      count: pendingReviewCourses,
    },
    {
      href: "/admin/reviews/financial-aid",
      label: "Hỗ trợ tài chính",
      count: pendingFinancialAids,
    },
    {
      href: "/admin/reviews/alerts",
      label: "Cảnh báo chất lượng",
      count: qualityAlertTotal,
    },
  ].filter((item) => item.count > 0);

  const displayName = userName.replace(/\s*\([^)]*\)/g, "").trim() || "Quản trị viên";

  return (
    <div className="relative w-full flex-1 bg-background min-h-screen">
      {/* Decorative background glow */}
      <div className="absolute top-0 left-0 w-full h-[40vh] bg-gradient-to-b from-primary/5 to-transparent pointer-events-none" />

      <main className="relative max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Standalone Executive Overview Header Banner */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-6 bg-primary text-primary-foreground rounded-2xl p-6 sm:p-8 shadow-lg">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-primary-foreground/10 text-primary-foreground border border-primary-foreground/20">
              <span className="size-2 rounded-full bg-primary-foreground" aria-hidden="true" />
              Bảng Điều Khiển Quản Trị Hệ Thống
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-balance">
              Xin chào, <span className="opacity-95">{displayName}</span>
            </h1>
            <p className="text-sm opacity-85 max-w-2xl">
              Theo dõi chỉ số KPI toàn sàn, xu hướng ghi danh theo lĩnh vực, doanh thu, mức hài lòng
              (CSAT) và tình hình cấp chứng chỉ theo thời gian thực.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              href="/admin/courses"
              className="relative inline-flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-primary-foreground text-primary hover:bg-primary-foreground/95 font-bold text-sm shadow-md transition-colors"
            >
              <Briefcase className="size-4 shrink-0" aria-hidden="true" />
              <span>Quản lý Chất lượng Khóa học</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              {totalActionablePending > 0 && (
                <Badge
                  variant="error"
                  size="large"
                  aria-label={`${totalActionablePending} mục đang chờ xử lý`}
                  className="absolute -top-2 -right-2 shadow-sm ring-2 ring-primary font-mono font-bold"
                >
                  {formatCornerBadgeCount(totalActionablePending)}
                </Badge>
              )}
            </Link>
          </div>
        </header>

        {/* Compact Actionable Pending Strip */}
        {pendingShortcuts.length > 0 && (
          <Surface
            variant="low"
            shape="2xl"
            className="px-4 py-3 border border-destructive/25 bg-destructive/5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <CircleAlert className="size-4 text-destructive shrink-0" aria-hidden="true" />
              <span>
                Đang có{" "}
                <strong className="font-mono text-destructive">
                  {formatNumber(totalActionablePending)}
                </strong>{" "}
                hạng mục chờ quản trị viên xử lý:
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pendingShortcuts.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-card border border-border hover:border-destructive/40 text-xs font-semibold text-foreground transition-colors"
                >
                  <span>{item.label}</span>
                  <Badge variant="error" size="large" className="font-mono font-bold">
                    {formatCornerBadgeCount(item.count)}
                  </Badge>
                </Link>
              ))}
            </div>
          </Surface>
        )}

        {/* Quick Admin Operations Navigation Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          <QuickAction
            href="/admin/reviews/instructors"
            icon={CheckCircle2}
            iconClassName="bg-success/10 text-success"
            title="Duyệt Đơn Giảng Viên"
            description="Xét duyệt đơn đăng ký tác giả/giảng viên"
            count={identityQuery.data?.pendingInstructorApplications}
            isLoadingCount={identityQuery.isPending}
            isPendingQueue
          />
          <QuickAction
            href="/admin/reviews/courses"
            icon={Clock}
            iconClassName="bg-warning/10 text-warning-text"
            title="Duyệt Khóa Học"
            description="Kiểm duyệt khóa học & bản sửa học liệu chờ duyệt"
            count={pendingCourseReviewsCount}
            isLoadingCount={catalogQuery.isPending}
            isPendingQueue
          />
          <QuickAction
            href="/admin/reviews/financial-aid"
            icon={CircleDollarSign}
            iconClassName="bg-primary/10 text-primary"
            title="Duyệt Hỗ Trợ Tài Chính"
            description="Xét duyệt đơn xin học bổng của học viên"
            count={certificateQuery.data?.pendingFinancialAids}
            isLoadingCount={certificateQuery.isPending}
            isPendingQueue
          />
          <QuickAction
            href="/admin/courses"
            icon={BookOpen}
            iconClassName="bg-primary/10 text-primary"
            title="Quản Lý Khóa Học"
            description="Bảng chất lượng, tỷ lệ hoàn thành & CSAT"
            count={catalogQuery.data?.publishedCourses}
            isLoadingCount={catalogQuery.isPending}
          />
          <QuickAction
            href="/admin/taxonomy"
            icon={List}
            iconClassName="bg-accent text-accent-foreground"
            title="Quản Lý Danh Mục"
            description="Cấu hình cây chủ đề và môn học"
            count={catalogQuery.data?.categoryCount}
            isLoadingCount={catalogQuery.isPending}
          />
          <QuickAction
            href="/admin/partners"
            icon={Building2}
            iconClassName="bg-info/10 text-info"
            title="Quản Trị Đối Tác"
            description="Trường đại học và doanh nghiệp"
            count={partnersQuery.data?.length}
            isLoadingCount={isAuthenticated && isSuperAdmin && partnersQuery.isPending}
          />
          <QuickAction
            href="/admin/announcements"
            icon={Megaphone}
            iconClassName="bg-primary/10 text-primary"
            title="Thông Báo Hệ Thống"
            description="Gửi thông báo tới toàn bộ người dùng"
            count={announcementsQuery.data?.total}
            isLoadingCount={announcementsQuery.isPending}
          />
          <QuickAction
            href="/admin/emails"
            icon={Mail}
            iconClassName="bg-primary/10 text-primary"
            title="Hệ Thống Email"
            description="Hàng đợi Outbox, SMTP & gửi thông báo"
          />
        </div>

        {failedQuery && (
          <Surface
            variant="low"
            shape="2xl"
            className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-destructive/30"
          >
            <div>
              <h2 className="text-sm font-extrabold text-destructive">
                Không thể tải số liệu dashboard
              </h2>
              <p className="text-xs text-muted-foreground">{failedQuery.error?.message}</p>
            </div>
            <Button variant="outlined" size="sm" onClick={refetchFailed}>
              Thử lại
            </Button>
          </Surface>
        )}

        <AdminOverviewCards
          identityStats={identityQuery.data}
          catalogStats={catalogQuery.data}
          learningStats={learningQuery.data}
          paymentStats={paymentQuery.data}
          certificateStats={certificateQuery.data}
          defaultMetric="learning"
        />
      </main>
    </div>
  );
}
