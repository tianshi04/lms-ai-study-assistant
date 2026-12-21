"use client";

import { use, useState, Suspense } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  BookOpen,
  ExternalLink,
  GraduationCap,
  KeyRound,
  Mail,
  Settings,
  UserPlus,
  Users,
} from "lucide-react";

import { formatNumber } from "@/components/dashboard/admin/formatters";
import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Progress } from "@/components/ui/Progress";
import { Skeleton } from "@/components/ui/Skeleton";
import { Surface } from "@/components/ui/Surface";
import { Tabs } from "@/components/ui/Tabs";
import { canViewOrgAnalytics, formatOrgRoleLabel, isOrgTA } from "@/lib/org_permissions";
import {
  useMyOrganizationsQuery,
  useOrganizationCatalogStatsQuery,
  useOrganizationCertificateStatsQuery,
  useOrganizationIdentityStatsQuery,
  usePartnerDetailQuery,
} from "@/lib/query_hooks";

import { OrgCertificatesTab } from "./components/OrgCertificatesTab";
import { usePageAction } from "@/lib/ai_page_actions";
import { OrgCoursesQualityTab } from "./components/OrgCoursesQualityTab";
import { OrgHeaderNav } from "./components/OrgHeaderNav";
import { OrgSeatHoldersTab } from "./components/OrgSeatHoldersTab";

const SEAT_QUOTA_WARNING_RATIO = 0.8;

function OrgManageContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { userRole, isSuperAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: myOrgsLoading } = useMyOrganizationsQuery();

  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const roleUpper = (currentOrg?.roleInOrg || "").toUpperCase();
  const isOwnerOrAdmin =
    isSuperAdmin ||
    userRole === "3" ||
    (userRole || "").toUpperCase().includes("ADMIN") ||
    roleUpper.includes("ADMIN") ||
    roleUpper.includes("OWNER");
  const canViewAnalytics = isOwnerOrAdmin || canViewOrgAnalytics(currentOrg);

  const isCommunityOrg = slug === "partner_community";
  const { data: partner } = usePartnerDetailQuery(slug, {
    enabled: Boolean(slug) && !isCommunityOrg,
  });

  const { data: idStats, isLoading: idStatsLoading } = useOrganizationIdentityStatsQuery(slug, {
    enabled: canViewAnalytics,
  });
  const { data: catStats, isLoading: catStatsLoading } = useOrganizationCatalogStatsQuery(slug, {
    enabled: canViewAnalytics,
  });
  const { data: certStats, isLoading: certStatsLoading } = useOrganizationCertificateStatsQuery(
    slug,
    { enabled: canViewAnalytics },
  );

  const orgName = partner?.name || currentOrg?.name || (isCommunityOrg ? "LMS AI Platform" : slug);

  const memberCount = idStats?.memberCount ?? 0;
  const instructorCount = idStats?.instructorCount ?? 0;
  const pendingInvitationCount = idStats?.pendingInvitationCount ?? 0;
  const activeLicenseCount = idStats?.activeLicenseCount ?? 0;
  const totalSeats = idStats?.totalSeats ?? 0;
  const usedSeats = idStats?.usedSeats ?? 0;

  const totalCourses = catStats?.totalCourses ?? 0;
  const publishedCourses = catStats?.publishedCourses ?? 0;
  const pendingReviewCourses = catStats?.pendingReviewCourses ?? 0;
  const averageRating = catStats?.averageRating ?? 0;

  const certificatesIssued = certStats?.certificatesIssued ?? 0;
  const certificatesRevoked = certStats?.certificatesRevoked ?? 0;

  const [activeTab, setActiveTab] = useState<"courses" | "seats" | "certificates">("courses");

  usePageAction({
    id: "switch-org-overview-tab",
    label: "Chuyển tab quản trị tổ chức (courses / seats / certificates)",
    policy: "auto",
    paramsHint: "courses | seats | certificates",
    run: (value) => {
      const normalized = (value || "").trim().toLowerCase();
      if (normalized === "courses" || normalized === "seats" || normalized === "certificates") {
        setActiveTab(normalized);
        return `Đã chuyển sang tab ${normalized}.`;
      }
      throw new Error("Tab không hợp lệ. Hãy chọn courses, seats hoặc certificates.");
    },
  });

  const isSeatQuotaWarning = totalSeats > 0 && usedSeats / totalSeats >= SEAT_QUOTA_WARNING_RATIO;

  if (!canViewAnalytics && myOrgsLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh] text-muted-foreground gap-2">
        <Progress.Circular size="sm" />
        <span className="text-sm">Đang kiểm tra quyền truy cập tổ chức…</span>
      </div>
    );
  }

  if (!canViewAnalytics) {
    const isTAInThisOrg = currentOrg ? isOrgTA([currentOrg]) : false;
    return (
      <div className="w-full flex-1 bg-background min-h-dvh">
        <main className="relative max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
          <OrgHeaderNav
            slug={slug}
            orgName={orgName}
            avatarUrl={partner?.logoUrl || currentOrg?.avatarUrl}
            activeTab="manage"
            isOwnerOrAdmin={false}
          />

          <Surface variant="low" shape="2xl" padding="lg" className="space-y-4">
            <div className="space-y-1">
              <Badge size="pill" variant="secondary">
                Vai trò của bạn: {formatOrgRoleLabel(currentOrg?.roleInOrg)}
              </Badge>
              <h2 className="text-lg font-bold text-foreground">
                {isTAInThisOrg
                  ? `Không gian cộng tác Trợ giảng tại ${orgName}`
                  : `Thông tin Tổ chức ${orgName}`}
              </h2>
              <p className="text-sm text-muted-foreground max-w-2xl">
                {isTAInThisOrg
                  ? "Với vai trò Trợ giảng (TA), bạn làm việc chính tại Studio Giảng dạy để hỗ trợ biên tập nội dung, chấm bài tự luận/Peer Review và giải đáp Q&A. Thống kê tổng quan và quản trị suất học chỉ dành cho Chủ sở hữu và Giảng viên Tổ chức."
                  : `Với vai trò Thành viên Tổ chức (MEMBER), bạn được mở khóa chế độ học đầy đủ (làm bài tính điểm và nhận chứng chỉ) cho toàn bộ khóa học do ${orgName} tạo và phát hành, đồng thời có thể xem danh sách thành viên hoặc tự rời tổ chức khi cần. Thống kê tổng quan và quản trị chỉ dành cho Chủ sở hữu và Giảng viên Tổ chức.`}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
              {isTAInThisOrg ? (
                <Card
                  variant="outlined"
                  interactive
                  render={<Link href="/studio" />}
                  className="group flex items-start gap-3.5"
                >
                  <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <GraduationCap className="size-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1 text-sm">
                      Mở Studio Giảng dạy
                      <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Chấm bài, quản lý Q&amp;A và hỗ trợ các khóa học được phân công.
                    </p>
                  </div>
                </Card>
              ) : (
                <Card
                  variant="outlined"
                  interactive
                  render={<Link href="/courses" />}
                  className="group flex items-start gap-3.5"
                >
                  <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <BookOpen className="size-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1 text-sm">
                      Khám phá Khóa học
                      <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Xem các khóa học công khai và khóa học thuộc phạm vi tổ chức.
                    </p>
                  </div>
                </Card>
              )}

              <Card
                variant="outlined"
                interactive
                render={<Link href={`/org/${slug}/members`} />}
                className="group flex items-start gap-3.5"
              >
                <div className="size-10 rounded-xl bg-info/10 text-info flex items-center justify-center shrink-0">
                  <Users className="size-5" aria-hidden="true" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="font-bold text-foreground group-hover:text-info transition-colors flex items-center gap-1 text-sm">
                    Thành viên Tổ chức
                    <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Xem danh sách giảng viên, đồng nghiệp hoặc rời tổ chức.
                  </p>
                </div>
              </Card>

              {partner?.slug && (
                <Card
                  variant="outlined"
                  interactive
                  render={<Link href={`/partners/${partner.slug}`} />}
                  className="group flex items-start gap-3.5"
                >
                  <div className="size-10 rounded-xl bg-success/10 text-success flex items-center justify-center shrink-0">
                    <ExternalLink className="size-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <h3 className="font-bold text-foreground group-hover:text-success transition-colors flex items-center gap-1 text-sm">
                      Trang Đối tác Công khai
                      <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Xem hồ sơ thương hiệu và khóa học công khai của tổ chức.
                    </p>
                  </div>
                </Card>
              )}
            </div>
          </Surface>
        </main>
      </div>
    );
  }

  return (
    <div className="w-full flex-1 bg-background min-h-dvh">
      <main className="relative max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <OrgHeaderNav
          slug={slug}
          orgName={orgName}
          avatarUrl={partner?.logoUrl || currentOrg?.avatarUrl}
          activeTab="manage"
          isOwnerOrAdmin={isOwnerOrAdmin}
        />

        {/* Real-time Bounded-Context KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {/* Card 1: Identity — Members & Invitations */}
          <Surface variant="low" shape="2xl" padding="md" className="flex items-start gap-4">
            <div className="size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Users className="size-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Tổng Thành viên
              </p>
              {idStatsLoading ? (
                <Skeleton className="h-9 w-16 mt-0.5" />
              ) : (
                <p className="text-3xl font-black text-foreground font-mono">
                  {formatNumber(memberCount)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {`${formatNumber(instructorCount)} giảng viên · ${formatNumber(pendingInvitationCount)} lời mời đang chờ`}
              </p>
            </div>
          </Surface>

          {/* Card 2: Catalog — Courses & Pending Approvals */}
          <Surface variant="low" shape="2xl" padding="md" className="flex items-start gap-4">
            <div className="size-12 rounded-2xl bg-info/10 text-info flex items-center justify-center shrink-0">
              <BookOpen className="size-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Tổng Khóa học Tổ chức
                </p>
                {pendingReviewCourses > 0 && (
                  <Badge size="pill" variant="warning">
                    {formatNumber(pendingReviewCourses)} chờ duyệt
                  </Badge>
                )}
              </div>
              {catStatsLoading ? (
                <Skeleton className="h-9 w-16 mt-0.5" />
              ) : (
                <p className="text-3xl font-black text-info font-mono">
                  {formatNumber(totalCourses)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Khóa học Đã Xuất Bản: {formatNumber(publishedCourses)}
              </p>
            </div>
          </Surface>

          {/* Card 3: Identity — Enterprise Seat Utilization */}
          <Surface variant="low" shape="2xl" padding="md" className="flex items-start gap-4">
            <div className="size-12 rounded-2xl bg-warning/10 text-warning-text flex items-center justify-center shrink-0">
              <KeyRound className="size-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Hạn mức Seat Doanh nghiệp
                </p>
                {isSeatQuotaWarning && (
                  <Badge size="pill" variant="warning">
                    Sắp đầy
                  </Badge>
                )}
              </div>
              {idStatsLoading ? (
                <Skeleton className="h-8 w-28 mt-0.5" />
              ) : (
                <p className="text-2xl font-black text-foreground font-mono">
                  {formatNumber(usedSeats)} / {formatNumber(totalSeats)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {formatNumber(activeLicenseCount)} giấy phép đang hoạt động
              </p>
            </div>
          </Surface>

          {/* Card 4: Certificate — Issued OpenBadges & CSAT */}
          <Surface variant="low" shape="2xl" padding="md" className="flex items-start gap-4">
            <div className="size-12 rounded-2xl bg-success/10 text-success flex items-center justify-center shrink-0">
              <Award className="size-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Chứng chỉ Đã Cấp
              </p>
              {certStatsLoading ? (
                <Skeleton className="h-9 w-16 mt-0.5" />
              ) : (
                <p className="text-3xl font-black text-success font-mono">
                  {formatNumber(certificatesIssued)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                {`${formatNumber(certificatesRevoked)} đã thu hồi · Đánh giá ${averageRating > 0 ? `${averageRating.toFixed(1)} ★` : "—"}`}
              </p>
            </div>
          </Surface>
        </div>

        {/* Quick Navigation Shortcuts */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card
            variant="outlined"
            interactive
            render={<Link href={`/org/${slug}/members`} />}
            className="group flex items-start gap-3.5"
          >
            <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <UserPlus className="size-5" aria-hidden="true" />
            </div>
            <div className="space-y-0.5 min-w-0">
              <h3 className="font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1 text-sm">
                Thành viên Tổ chức
                <ArrowRight
                  aria-hidden="true"
                  className="size-3.5 text-muted-foreground group-hover:text-primary transition-colors"
                />
              </h3>
              <p className="text-xs text-muted-foreground">
                Quản lý danh sách giảng viên & đồng nghiệp.
              </p>
            </div>
          </Card>

          {isOwnerOrAdmin && (
            <>
              <Card
                variant="outlined"
                interactive
                render={<Link href={`/org/${slug}/members?tab=invitations`} />}
                className="group flex items-start gap-3.5"
              >
                <div className="size-10 rounded-xl bg-warning/10 text-warning-text flex items-center justify-center shrink-0">
                  <Mail className="size-5" aria-hidden="true" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="font-bold text-foreground group-hover:text-warning-text transition-colors flex items-center gap-1 text-sm">
                    Lời mời đã gửi ({formatNumber(pendingInvitationCount)})
                    <ArrowRight
                      aria-hidden="true"
                      className="size-3.5 text-muted-foreground group-hover:text-warning-text transition-colors"
                    />
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Theo dõi lời mời gia nhập & cấp Seat.
                  </p>
                </div>
              </Card>

              <Card
                variant="outlined"
                interactive
                render={<Link href={`/org/${slug}/settings`} />}
                className="group flex items-start gap-3.5"
              >
                <div className="size-10 rounded-xl bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                  <Settings className="size-5" aria-hidden="true" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <h3 className="font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1 text-sm">
                    Thương hiệu & Ký số
                    <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Logo, domain email, người ký & khóa OpenBadges.
                  </p>
                </div>
              </Card>
            </>
          )}

          {partner?.slug && (
            <Card
              variant="outlined"
              interactive
              render={<Link href={`/partners/${partner.slug}`} />}
              className="group flex items-start gap-3.5"
            >
              <div className="size-10 rounded-xl bg-success/10 text-success flex items-center justify-center shrink-0">
                <ExternalLink className="size-5" aria-hidden="true" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <h3 className="font-bold text-foreground group-hover:text-success transition-colors flex items-center gap-1 text-sm">
                  Trang Đối tác Công khai
                  <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </h3>
                <p className="text-xs text-muted-foreground">
                  Xem hồ sơ thương hiệu hiển thị cho học viên.
                </p>
              </div>
            </Card>
          )}
        </div>

        {/* Server-Paginated Management Tabs */}
        <Surface variant="low" shape="2xl" padding="lg">
          <Tabs
            value={activeTab}
            onValueChange={(val) => {
              if (val === "courses" || val === "seats" || val === "certificates") {
                setActiveTab(val);
              }
            }}
          >
            <Tabs.List aria-label="Phân hệ quản trị tổ chức">
              <Tabs.Trigger value="courses">
                <BookOpen className="size-4" aria-hidden="true" />
                Chất lượng & Phê duyệt Khóa học
                {pendingReviewCourses > 0 && (
                  <Badge size="pill" variant="warning">
                    {formatNumber(pendingReviewCourses)}
                  </Badge>
                )}
              </Tabs.Trigger>
              <Tabs.Trigger value="seats">
                <KeyRound className="size-4" aria-hidden="true" />
                Quản lý Seat & Học viên ({formatNumber(usedSeats)})
              </Tabs.Trigger>
              <Tabs.Trigger value="certificates">
                <Award className="size-4" aria-hidden="true" />
                Chứng chỉ Đã Cấp ({formatNumber(certificatesIssued)})
              </Tabs.Trigger>
            </Tabs.List>

            <Tabs.Content value="courses">
              <OrgCoursesQualityTab organizationId={slug} isOwnerOrAdmin={isOwnerOrAdmin} />
            </Tabs.Content>

            <Tabs.Content value="seats">
              <OrgSeatHoldersTab
                organizationId={slug}
                organizationName={orgName}
                isOwnerOrAdmin={isOwnerOrAdmin}
              />
            </Tabs.Content>

            <Tabs.Content value="certificates">
              <OrgCertificatesTab organizationId={slug} />
            </Tabs.Content>
          </Tabs>
        </Surface>
      </main>
    </div>
  );
}

export default function OrgManagePage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[50vh] text-muted-foreground gap-2">
          <Progress.Circular size="sm" />
          <span className="text-sm">Đang tải bảng điều khiển…</span>
        </div>
      }
    >
      <OrgManageContent params={params} />
    </Suspense>
  );
}
