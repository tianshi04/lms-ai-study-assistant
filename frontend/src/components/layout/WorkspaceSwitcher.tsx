"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  GraduationCap,
  LayoutGrid,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Menu } from "@/components/ui/Menu";
import {
  useInstructorCoursesQuery,
  useMyInvitationsQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { cn } from "@/lib/utils";

export type WorkspacePlane = "learner" | "studio" | "org" | "admin";

interface WorkspaceOption {
  id: WorkspacePlane;
  label: string;
  description: string;
  href: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
}

export function WorkspaceSwitcher({
  currentPlane,
  className,
}: {
  currentPlane?: WorkspacePlane;
  className?: string;
}) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = React.useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = React.useCallback(
    (next: boolean) => setOpenPath(next ? pathname : null),
    [pathname],
  );
  const { isAuthenticated, isInstructorOrAdmin, isSuperAdmin } = useAuth();

  const { data: myOrgs = [] } = useMyOrganizationsQuery({ enabled: isAuthenticated });
  const { data: pendingInvites = [] } = useMyInvitationsQuery(InvitationStatus.PENDING, {
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  const { data: teachingCourses = [] } = useInstructorCoursesQuery(20, {
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
  });

  const activePlane: WorkspacePlane = React.useMemo(() => {
    if (currentPlane) return currentPlane;
    if (pathname?.startsWith("/admin")) return "admin";
    if (pathname?.startsWith("/studio")) return "studio";
    if (pathname?.startsWith("/org")) return "org";
    return "learner";
  }, [currentPlane, pathname]);

  const realOrgs = React.useMemo(
    () =>
      myOrgs.filter((org) => org.id !== "partner_community" && org.slug !== "partner_community"),
    [myOrgs],
  );

  const primaryOwnedOrg = React.useMemo(
    () =>
      realOrgs.find((org) => {
        const r = (org.roleInOrg || "").toUpperCase();
        return r.includes("OWNER") || r.includes("ADMIN");
      }) ?? realOrgs[0],
    [realOrgs],
  );

  const isOrgTA = React.useMemo(
    () => myOrgs.some((org) => (org.roleInOrg || "").toUpperCase() === "TA"),
    [myOrgs],
  );

  const canAccessStudio = isInstructorOrAdmin || isOrgTA || teachingCourses.length > 0;
  const canAccessOrg = isSuperAdmin || realOrgs.length > 0 || pendingInvites.length > 0;

  const workspaces = React.useMemo<WorkspaceOption[]>(() => {
    const items: WorkspaceOption[] = [
      {
        id: "learner",
        label: "Học tập",
        description: "Khóa học, tiến độ & chứng chỉ",
        href: "/my-learning",
        icon: BookOpen,
      },
    ];

    if (canAccessStudio) {
      items.push({
        id: "studio",
        label: "Studio Giảng dạy",
        description: "Biên soạn, chấm bài & học viên",
        href: "/studio",
        icon: GraduationCap,
      });
    }

    if (canAccessOrg) {
      items.push({
        id: "org",
        label: "Tổ chức B2B",
        description: primaryOwnedOrg?.name || "Quản trị thành viên & suất học",
        href: primaryOwnedOrg?.slug ? `/org/${primaryOwnedOrg.slug}` : "/org",
        icon: Building2,
      });
    }

    if (isSuperAdmin) {
      items.push({
        id: "admin",
        label: "Quản trị Hệ thống",
        description: "Kiểm duyệt, đối tác & vận hành",
        href: "/admin",
        icon: ShieldCheck,
      });
    }

    return items;
  }, [canAccessStudio, canAccessOrg, primaryOwnedOrg, isSuperAdmin]);

  if (!isAuthenticated || workspaces.length <= 1) return null;

  const currentOption = workspaces.find((w) => w.id === activePlane) ?? workspaces[0];
  const CurrentIcon = currentOption.icon;

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <Menu.Trigger
        id="workspace-switcher-trigger"
        aria-label="Chuyển không gian làm việc"
        className={cn(
          "inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold bg-surface-container-high hover:bg-surface-container-highest text-on-surface border border-outline-variant transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0",
          className,
        )}
      >
        <CurrentIcon className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline max-w-[140px] truncate">{currentOption.label}</span>
        <ChevronDown className="w-3.5 h-3.5 text-on-surface-variant shrink-0" aria-hidden="true" />
      </Menu.Trigger>

      <Menu.Content sideOffset={10} align="end" className="w-72 p-1.5">
        <div className="px-3 py-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-on-surface-variant border-b border-outline-variant/50 mb-1">
          <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Không gian làm việc</span>
        </div>

        {workspaces.map((ws) => {
          const Icon = ws.icon;
          const isCurrent = ws.id === activePlane;
          return (
            <Menu.Item
              key={ws.id}
              render={<Link href={ws.href} />}
              onClick={() => setOpen(false)}
              className={cn(
                "w-full rounded-xl px-3 py-2.5 flex items-center gap-3",
                isCurrent && "bg-secondary-container/70 text-on-secondary-container",
              )}
            >
              <div
                className={cn(
                  "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                  isCurrent
                    ? "bg-primary text-primary-foreground"
                    : "bg-surface-container text-on-surface-variant",
                )}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-tight truncate">{ws.label}</p>
                <p className="text-[11px] text-on-surface-variant truncate mt-0.5">
                  {ws.description}
                </p>
              </div>
              {isCurrent && <Check className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />}
            </Menu.Item>
          );
        })}
      </Menu.Content>
    </Menu>
  );
}
