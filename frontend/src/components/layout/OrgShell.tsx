"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
  Award,
  BookOpen,
  Building2,
  ChevronDown,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Settings,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Sidebar, useSidebar } from "@/components/ui/Sidebar";
import { ShellTopbar } from "@/components/layout/ShellTopbar";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { Menu } from "@/components/ui/Menu";
import { useMyOrganizationsQuery, usePartnersQuery } from "@/lib/query_hooks";
import { canViewOrgAnalytics, hasOrgTeachingRole, isOrgOwner } from "@/lib/org_permissions";

function OrgSwitcherInSidebar({ activeSlug }: { activeSlug?: string }) {
  const pathname = usePathname();
  const { collapsed } = useSidebar();
  const { isAuthenticated, isSuperAdmin } = useAuth();
  const [openPath, setOpenPath] = React.useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = (next: boolean) => setOpenPath(next ? pathname : null);

  const { data: myOrgs = [] } = useMyOrganizationsQuery({ enabled: isAuthenticated });
  const { data: allPartners = [] } = usePartnersQuery({
    enabled: isAuthenticated && isSuperAdmin,
    staleTime: 60_000,
  });

  const orgOptions = React.useMemo(() => {
    const items =
      isSuperAdmin && allPartners.length > 0
        ? allPartners.map((p) => ({
            id: p.id,
            slug: p.slug || p.id,
            name: p.name,
          }))
        : myOrgs.map((o) => ({
            id: o.id,
            slug: o.slug || o.id,
            name: o.name,
          }));

    return [...items].sort((a, b) => {
      const aIsPlatform = a.id === "partner_community" || a.slug === "lms-ai-platform";
      const bIsPlatform = b.id === "partner_community" || b.slug === "lms-ai-platform";
      if (aIsPlatform && !bIsPlatform) return -1;
      if (!aIsPlatform && bIsPlatform) return 1;
      return 0;
    });
  }, [isSuperAdmin, allPartners, myOrgs]);

  const currentOrg = orgOptions.find((o) => o.slug === activeSlug || o.id === activeSlug);

  if (collapsed || orgOptions.length === 0) return null;

  return (
    <div className="px-2.5 pt-3 pb-1">
      <Menu open={open} onOpenChange={setOpen}>
        <Menu.Trigger
          aria-label="Chọn tổ chức quản trị"
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="size-4 text-primary shrink-0" aria-hidden="true" />
            <span className="text-xs font-bold text-on-surface truncate">
              {currentOrg?.name || "Chọn Tổ chức"}
            </span>
          </div>
          <ChevronDown className="size-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
        </Menu.Trigger>

        <Menu.Content sideOffset={6} align="start" className="w-60 p-1.5 max-h-72 overflow-y-auto">
          {orgOptions.map((org) => (
            <Menu.Item
              key={org.id}
              render={<Link href={`/org/${org.slug}`} />}
              onClick={() => setOpen(false)}
              className="w-full rounded-xl px-3 py-2 text-xs font-semibold truncate"
            >
              <Building2 className="size-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="truncate">{org.name}</span>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu>
    </div>
  );
}

function OrgSidebarBody() {
  const pathname = usePathname();
  const params = useParams();
  const activeSlug = typeof params?.slug === "string" ? params.slug : undefined;
  const { collapsed } = useSidebar();
  const { isAuthenticated, isSuperAdmin } = useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery({ enabled: isAuthenticated });

  const currentMembership = myOrgs.find((o) => o.slug === activeSlug || o.id === activeSlug);
  const isOwnerOrAdmin = isSuperAdmin || isOrgOwner(currentMembership);
  const canViewAnalytics = isSuperAdmin || canViewOrgAnalytics(currentMembership);
  const canOpenStudio = isSuperAdmin || hasOrgTeachingRole(myOrgs);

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
            <BrandLogo size="sm" href={activeSlug ? `/org/${activeSlug}` : "/org"} showText={true}>
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo.Icon size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-foreground leading-tight truncate">
                    LMS Partner
                  </p>
                  <p className="text-xs font-medium text-muted-foreground tracking-wide leading-tight">
                    Cổng tổ chức
                  </p>
                </div>
              </div>
            </BrandLogo>
            <Sidebar.CollapseButton />
          </>
        )}
      </Sidebar.Header>

      <OrgSwitcherInSidebar activeSlug={activeSlug} />

      <Sidebar.Content>
        <Sidebar.Group>
          <Sidebar.GroupLabel>Điều hành</Sidebar.GroupLabel>
          <Sidebar.Item
            href="/org"
            label="Tổ chức của tôi"
            icon={Building2}
            active={isActive("/org", true)}
          />
          {activeSlug && (
            <Sidebar.Item
              href={`/org/${activeSlug}`}
              label="Tổng quan"
              icon={LayoutDashboard}
              active={isActive(`/org/${activeSlug}`, true)}
            />
          )}
        </Sidebar.Group>

        {activeSlug && canViewAnalytics && (
          <Sidebar.Group>
            <Sidebar.GroupLabel>Học thuật</Sidebar.GroupLabel>
            <Sidebar.Item
              href={`/org/${activeSlug}/courses`}
              label="Khóa học"
              icon={BookOpen}
              active={isActive(`/org/${activeSlug}/courses`)}
            />
            <Sidebar.Item
              href={`/org/${activeSlug}/certificates`}
              label="Chứng chỉ"
              icon={Award}
              active={isActive(`/org/${activeSlug}/certificates`)}
            />
          </Sidebar.Group>
        )}

        {activeSlug && (
          <Sidebar.Group>
            <Sidebar.GroupLabel>Tổ chức</Sidebar.GroupLabel>
            <Sidebar.Item
              href={`/org/${activeSlug}/members`}
              label="Thành viên"
              icon={Users}
              active={isActive(`/org/${activeSlug}/members`)}
            />
            {canViewAnalytics && (
              <Sidebar.Item
                href={`/org/${activeSlug}/seats`}
                label="Suất học"
                icon={KeyRound}
                active={isActive(`/org/${activeSlug}/seats`)}
              />
            )}
            {isOwnerOrAdmin && (
              <Sidebar.Item
                href={`/org/${activeSlug}/settings`}
                label="Cài đặt"
                icon={Settings}
                active={isActive(`/org/${activeSlug}/settings`)}
              />
            )}
          </Sidebar.Group>
        )}
      </Sidebar.Content>

      <Sidebar.Footer>
        {canOpenStudio && <Sidebar.Item href="/studio" label="Studio giảng dạy" icon={BookOpen} />}
        <Sidebar.Item href="/my-learning" label="Giao diện học viên" icon={GraduationCap} />
      </Sidebar.Footer>
    </>
  );
}

export function OrgSidebarShell() {
  return (
    <>
      <Sidebar.Root aria-label="Điều hướng Tổ chức">
        <OrgSidebarBody />
      </Sidebar.Root>
      <Sidebar.MobileDrawer title="Điều hướng Tổ chức">
        <OrgSidebarBody />
      </Sidebar.MobileDrawer>
    </>
  );
}

export function OrgTopbar() {
  return (
    <ShellTopbar
      plane="org"
      left={<span className="text-sm font-bold text-on-surface truncate">Quản trị tổ chức</span>}
    />
  );
}
