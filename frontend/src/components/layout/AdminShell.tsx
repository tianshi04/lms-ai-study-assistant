"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  List,
  Mail,
  Megaphone,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Sidebar, useSidebar } from "@/components/ui/Sidebar";
import { ShellTopbar } from "@/components/layout/ShellTopbar";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { useAdminCatalogStatsQuery } from "@/lib/queries/useCatalogQueries";
import { useAdminCertificateStatsQuery } from "@/lib/queries/useCertificateQueries";
import { useAdminIdentityStatsQuery } from "@/lib/queries/useIdentityQueries";

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

function AdminSidebarBody() {
  const pathname = usePathname();
  const { collapsed } = useSidebar();
  const { isAuthenticated, isSuperAdmin } = useAuth();
  const isHydrated = useIsHydrated();
  const enabled = isHydrated && isAuthenticated && isSuperAdmin;

  const { data: identityStats } = useAdminIdentityStatsQuery({ enabled });
  const { data: catalogStats } = useAdminCatalogStatsQuery({ enabled });
  const { data: certStats } = useAdminCertificateStatsQuery({ enabled });

  const isActive = (href: string, exact = false) => {
    if (!pathname) return false;
    if (exact) return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <>
      <Sidebar.Header>
        {collapsed ? (
          <Sidebar.CollapsedLogoToggle>
            <BrandLogo.Icon size="sm" />
          </Sidebar.CollapsedLogoToggle>
        ) : (
          <>
            <BrandLogo size="sm" href="/admin" showText={true}>
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo.Icon size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-foreground leading-tight truncate">
                    LMS Admin
                  </p>
                  <p className="text-xs font-medium text-muted-foreground tracking-wide leading-tight">
                    Điều hành hệ thống
                  </p>
                </div>
              </div>
            </BrandLogo>
            <Sidebar.CollapseButton />
          </>
        )}
      </Sidebar.Header>

      <Sidebar.Content>
        <Sidebar.Group>
          <Sidebar.GroupLabel>Điều hành</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/admin"
            label="Tổng quan"
            icon={LayoutDashboard}
            active={isActive("/admin", true)}
          />
          <Sidebar.Item
            href="/admin/announcements"
            label="Thông báo hệ thống"
            icon={Megaphone}
            active={isActive("/admin/announcements")}
          />
          <Sidebar.Item
            href="/admin/emails"
            label="Hệ thống email"
            icon={Mail}
            active={isActive("/admin/emails")}
          />
        </Sidebar.Group>

        <Sidebar.Group>
          <Sidebar.GroupLabel>Kiểm duyệt</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/admin/reviews/courses"
            label="Khóa học"
            icon={Clock}
            active={isActive("/admin/reviews/courses")}
            badgeCount={
              isHydrated
                ? (catalogStats?.pendingReviewCourses ?? 0) +
                  (catalogStats?.pendingItemRevisions ?? 0)
                : 0
            }
            badgeVariant="warning"
          />
          <Sidebar.Item
            href="/admin/reviews/instructors"
            label="Giảng viên"
            icon={CheckCircle2}
            active={isActive("/admin/reviews/instructors")}
            badgeCount={isHydrated ? identityStats?.pendingInstructorApplications : undefined}
            badgeVariant="warning"
          />
          <Sidebar.Item
            href="/admin/reviews/financial-aid"
            label="Học bổng"
            icon={CircleDollarSign}
            active={isActive("/admin/reviews/financial-aid")}
            badgeCount={isHydrated ? certStats?.pendingFinancialAids : undefined}
            badgeVariant="warning"
          />
        </Sidebar.Group>

        <Sidebar.Group>
          <Sidebar.GroupLabel>Học thuật</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/admin/courses"
            label="Khóa học"
            icon={BookOpen}
            active={isActive("/admin/courses")}
          />
          <Sidebar.Item
            href="/admin/taxonomy"
            label="Danh mục & cấp độ"
            icon={List}
            active={isActive("/admin/taxonomy")}
          />
          <Sidebar.Item
            href="/admin/certificates"
            label="Chứng chỉ"
            icon={Award}
            active={isActive("/admin/certificates")}
          />
        </Sidebar.Group>

        <Sidebar.Group>
          <Sidebar.GroupLabel>Đối tác</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/admin/partners"
            label="Đối tác"
            icon={Building2}
            active={isActive("/admin/partners")}
          />
          <Sidebar.Item
            href="/admin/enterprise-seats"
            label="Suất học"
            icon={KeyRound}
            active={isActive("/admin/enterprise-seats")}
          />
        </Sidebar.Group>
      </Sidebar.Content>

      <Sidebar.Footer>
        <Sidebar.Item href="/my-learning" label="Giao diện học viên" icon={GraduationCap} />
      </Sidebar.Footer>
    </>
  );
}

export function AdminSidebarShell() {
  return (
    <>
      <Sidebar.Root aria-label="Điều hướng Quản trị Hệ thống">
        <AdminSidebarBody />
      </Sidebar.Root>
      <Sidebar.MobileDrawer title="Điều hướng Quản trị Hệ thống">
        <AdminSidebarBody />
      </Sidebar.MobileDrawer>
    </>
  );
}

export function AdminTopbar() {
  return (
    <ShellTopbar
      plane="admin"
      left={
        <span className="text-sm font-bold text-on-surface truncate">
          Trung tâm Điều hành Hệ thống (Super Admin)
        </span>
      }
    />
  );
}
