"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Bell, Settings } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/providers/ThemeToggle";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { WorkspaceSwitcher } from "@/components/layout/WorkspaceSwitcher";
import { UserMenu } from "@/components/layout/UserMenu";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { hasOrgTeachingRole } from "@/lib/org_permissions";
import { cn } from "@/lib/utils";

const ACCOUNT_NAV = [
  { href: "/settings", label: "Cài đặt tài khoản", icon: Settings },
  { href: "/notifications", label: "Trung tâm thông báo", icon: Bell },
];

export function AccountHeader() {
  const { isAuthenticated, isSuperAdmin, isInstructorOrAdmin } = useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const canAccessStudio = isInstructorOrAdmin || hasOrgTeachingRole(myOrgs);
  const [isScrolled, setIsScrolled] = React.useState(false);

  React.useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 10);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const returnTarget = React.useMemo(() => {
    if (isSuperAdmin) return { href: "/admin", label: "Quay lại Quản trị" };
    if (canAccessStudio) return { href: "/studio", label: "Quay lại Studio" };
    return { href: "/my-learning", label: "Quay lại Việc học" };
  }, [isSuperAdmin, canAccessStudio]);

  return (
    <header
      className={cn(
        "sticky top-0 z-sticky h-16 shrink-0 transition-colors duration-[300ms] ease-m3-emphasized",
        isScrolled
          ? "bg-surface-container/90 backdrop-blur-md border-b border-outline-variant shadow-xs"
          : "bg-surface border-b border-transparent",
      )}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo size="sm" href={returnTarget.href} />
          <span className="text-outline-variant hidden sm:inline" aria-hidden="true">
            /
          </span>
          <Link
            href={returnTarget.href}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface-variant hover:text-primary transition-colors truncate"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>{returnTarget.label}</span>
          </Link>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <WorkspaceSwitcher
            currentPlane={isSuperAdmin ? "admin" : canAccessStudio ? "studio" : "learner"}
          />
          <ThemeToggle />
          <NotificationBell />
          <UserMenu variant="workspace" />
        </div>
      </div>
    </header>
  );
}

export function AccountSidebar() {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Điều hướng tài khoản"
      className="w-full md:w-56 shrink-0 flex md:flex-col gap-1.5 overflow-x-auto pb-2 md:pb-0"
    >
      {ACCOUNT_NAV.map((item) => {
        const Icon = item.icon;
        const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-sm transition-colors whitespace-nowrap",
              active
                ? "bg-secondary-container text-on-secondary-container font-bold"
                : "text-on-surface-variant font-medium hover:text-on-surface hover:bg-surface-container-high/60",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </aside>
  );
}
