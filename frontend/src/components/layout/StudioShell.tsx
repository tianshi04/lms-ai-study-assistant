"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  CircleDollarSign,
  ClipboardCheck,
  GraduationCap,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Sidebar, useSidebar } from "@/components/ui/Sidebar";
import { ShellTopbar } from "@/components/layout/ShellTopbar";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { useInstructorCoursesQuery, useMyOrganizationsQuery } from "@/lib/query_hooks";

function StudioSidebarBody() {
  const pathname = usePathname();
  const { collapsed } = useSidebar();
  const { isInstructorOrAdmin } = useAuth();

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
            <BrandLogo size="sm" href="/studio" showText={true}>
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo.Icon size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-foreground leading-tight truncate">
                    LMS Studio
                  </p>
                  <p className="text-[10px] font-semibold text-primary uppercase tracking-wider leading-tight">
                    Cổng Giảng dạy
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
          <Sidebar.GroupLabel>Giảng dạy &amp; Nội dung</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/studio"
            label="Tổng quan"
            icon={LayoutDashboard}
            active={isActive("/studio", true)}
          />
          <Sidebar.Item
            href="/studio/courses"
            label="Khóa học"
            icon={BookOpen}
            active={isActive("/studio/courses")}
          />
          {isInstructorOrAdmin && (
            <Sidebar.Item
              href="/studio/specializations"
              label="Chuyên ngành"
              icon={Layers}
              active={isActive("/studio/specializations")}
            />
          )}
        </Sidebar.Group>

        <Sidebar.Group>
          <Sidebar.GroupLabel>Đánh giá &amp; Học viên</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/studio/grading"
            label="Chấm bài & Phúc khảo"
            icon={ClipboardCheck}
            active={isActive("/studio/grading")}
          />
          {isInstructorOrAdmin && (
            <Sidebar.Item
              href="/studio/financial-aid"
              label="Duyệt Học bổng"
              icon={CircleDollarSign}
              active={isActive("/studio/financial-aid")}
            />
          )}
          <Sidebar.Item
            href="/studio/qna"
            label="Hỏi đáp lớp học"
            icon={MessageSquare}
            active={isActive("/studio/qna")}
          />
        </Sidebar.Group>

        {isInstructorOrAdmin && (
          <Sidebar.Group>
            <Sidebar.GroupLabel>Hồ sơ Giảng viên</Sidebar.GroupLabel>
            <Sidebar.Item
              href="/studio/settings"
              label="Chữ ký & Học hàm"
              icon={Settings}
              active={isActive("/studio/settings")}
            />
          </Sidebar.Group>
        )}
      </Sidebar.Content>

      <Sidebar.Footer>
        {isInstructorOrAdmin && !collapsed && (
          <Button
            variant="filled"
            size="sm"
            render={<Link href="/studio/courses/new" />}
            className="w-full justify-center gap-1.5 rounded-xl mb-1"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Tạo khóa học mới</span>
          </Button>
        )}
        <Sidebar.Item href="/my-learning" label="Giao diện Học viên" icon={GraduationCap} />
      </Sidebar.Footer>
    </>
  );
}

export function StudioSidebarShell() {
  return (
    <>
      <Sidebar.Root aria-label="Điều hướng Studio Giảng dạy">
        <StudioSidebarBody />
      </Sidebar.Root>
      <Sidebar.MobileDrawer title="Điều hướng Studio Giảng dạy">
        <StudioSidebarBody />
      </Sidebar.MobileDrawer>
    </>
  );
}

export function StudioTopbar() {
  return (
    <ShellTopbar
      plane="studio"
      left={
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-bold text-on-surface truncate">
            Không gian Giảng dạy &amp; Biên soạn
          </span>
        </div>
      }
    />
  );
}

export function StudioAccessBanner() {
  const { isAuthenticated, isInstructorOrAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: orgsLoading } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const { data: teachingCourses = [], isLoading: coursesLoading } = useInstructorCoursesQuery(10, {
    enabled: isAuthenticated && !isInstructorOrAdmin,
    retry: false,
  });

  if (!isAuthenticated || isInstructorOrAdmin || orgsLoading || coursesLoading) {
    return null;
  }

  const isOrgTA = myOrgs.some((o) => (o.roleInOrg || "").toUpperCase() === "TA");
  if (isOrgTA || teachingCourses.length > 0) {
    return null;
  }

  return (
    <div className="max-w-3xl mx-auto px-4 pt-6">
      <Surface
        variant="low"
        shape="2xl"
        className="p-6 border border-warning/30 bg-warning/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-warning-text shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-foreground">
              Tài khoản chưa có quyền Giảng viên hoặc Trợ giảng
            </p>
            <p className="text-xs text-muted-foreground">
              Bạn cần được duyệt hồ sơ Giảng viên hoặc được mời làm Cộng tác viên / Trợ giảng để
              quản lý khóa học tại Studio.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="filled" size="sm" render={<Link href="/become-an-instructor" />}>
            Đăng ký Giảng viên
          </Button>
          <Button variant="outlined" size="sm" render={<Link href="/my-learning" />}>
            Về trang học
          </Button>
        </div>
      </Surface>
    </div>
  );
}
