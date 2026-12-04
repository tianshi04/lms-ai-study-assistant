"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

import { useAuth } from "@/components/providers/AuthProvider";
import { UserDropdown } from "@/components/layout/UserDropdown";
import { ThemeToggle } from "@/components/providers/ThemeToggle";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { StreakBadge } from "@/components/player/StreakBadge";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { NavigationMenu } from "@/components/ui/NavigationMenu";
import { GoogleOneTapPrompt } from "@/components/auth/GoogleOneTapPrompt";
import {
  formatCornerBadgeCount,
  useAdminNavbarPendingCount,
} from "@/lib/queries/useAdminNavCounts";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { cn } from "@/lib/utils";

export function Navbar() {
  const { userName, isInstructorOrAdmin, isSuperAdmin } = useAuth();
  const { totalActionablePending } = useAdminNavbarPendingCount();
  const { data: myOrgs = [] } = useMyOrganizationsQuery();
  const isOrgTA = myOrgs.some((o) => (o.roleInOrg || "").toUpperCase() === "TA");
  const ownedOrg = myOrgs.find((org) => {
    if (org.id === "partner_community") return false;
    const roleUpper = (org.roleInOrg || "").toUpperCase();
    return roleUpper.includes("OWNER") || roleUpper.includes("ADMIN");
  });
  const ownedOrgSlug = ownedOrg ? ownedOrg.slug || ownedOrg.id : "";
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const isActive = (path: string) => {
    if (!pathname) return false;
    if (path === "/") return pathname === "/";
    return pathname.startsWith(path);
  };

  const isAdminWorkspaceActive = Boolean(
    pathname && pathname.startsWith("/admin") && pathname !== "/admin/dashboard",
  );

  const getLinkClassesByActive = (active: boolean) =>
    cn(
      "relative px-4 py-2 rounded-full transition-colors font-medium",
      active
        ? "text-on-secondary-container font-bold bg-secondary-container shadow-xs"
        : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/60",
    );

  const getLinkClasses = (path: string) => getLinkClassesByActive(isActive(path));

  const getMobileLinkClassesByActive = (active: boolean) =>
    cn(
      "block px-4 py-2.5 rounded-full text-sm font-medium transition-colors",
      active
        ? "font-bold text-on-secondary-container bg-secondary-container"
        : "text-on-surface-variant hover:bg-surface-container-high/60",
    );

  const getMobileLinkClasses = (path: string) => getMobileLinkClassesByActive(isActive(path));

  return (
    <header
      className={cn(
        "sticky top-0 z-sticky transition-colors duration-m3-medium-2 ease-m3-emphasized",
        isScrolled
          ? "bg-surface-container/90 backdrop-blur-md border-b border-outline-variant shadow-xs"
          : "bg-surface border-b border-transparent shadow-none",
      )}
    >
      {!userName && <GoogleOneTapPrompt />}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
        {/* Left Section: Brand Logo & Navigation Links */}
        <div className="flex items-center gap-3 lg:gap-6 min-w-0">
          <BrandLogo size="md" />

          {/* Navigation Links (Desktop) */}
          <NavigationMenu.Root className="hidden lg:flex items-center">
            <NavigationMenu.List className="gap-1.5 xl:gap-2 whitespace-nowrap">
              <NavigationMenu.Item>
                <Link href="/courses" className={getLinkClasses("/courses")}>
                  {"Khóa học"}
                </Link>
              </NavigationMenu.Item>
              {userName && (
                <>
                  <NavigationMenu.Item>
                    <Link href="/my-learning" className={getLinkClasses("/my-learning")}>
                      {"Việc học của tôi"}
                    </Link>
                  </NavigationMenu.Item>
                  <NavigationMenu.Item>
                    <Link href="/forum" className={getLinkClasses("/forum")}>
                      {"Thảo luận"}
                    </Link>
                  </NavigationMenu.Item>
                </>
              )}

              {/* Render Instructor Portal for authorized roles */}
              {isInstructorOrAdmin && (
                <NavigationMenu.Item>
                  <Link
                    href="/instructor/courses"
                    className={`${getLinkClasses("/instructor/courses")} flex items-center gap-1.5`}
                  >
                    <span>{"Giảng Viên"}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                      Portal
                    </span>
                  </Link>
                </NavigationMenu.Item>
              )}

              {/* Render Organization Portal for Organization Owners / Admins */}
              {ownedOrgSlug && (
                <NavigationMenu.Item>
                  <Link
                    href={`/organizations/${ownedOrgSlug}/manage`}
                    className={`${getLinkClasses("/organizations/")} flex items-center gap-1.5`}
                  >
                    <span>{"Tổ chức"}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                      Portal
                    </span>
                  </Link>
                </NavigationMenu.Item>
              )}

              {/* Render TA Portal for organization Teaching Assistants */}
              {isOrgTA && !isInstructorOrAdmin && (
                <NavigationMenu.Item>
                  <Link
                    href="/ta/dashboard"
                    className={`${getLinkClasses("/ta/dashboard")} flex items-center gap-1.5`}
                  >
                    <span>{"Trợ giảng"}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                      TA Portal
                    </span>
                  </Link>
                </NavigationMenu.Item>
              )}

              {/* Render Admin Workspace Portal Link */}
              {isSuperAdmin && (
                <NavigationMenu.Item>
                  <Link
                    href="/admin/enterprise"
                    className={`${getLinkClassesByActive(isAdminWorkspaceActive)} flex items-center gap-1.5`}
                  >
                    <span>Admin</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                      Portal
                    </span>
                    {totalActionablePending > 0 && (
                      <Badge
                        variant="error"
                        size="large"
                        aria-label={`${totalActionablePending} mục quản trị chờ xử lý`}
                        className="absolute -top-1 -right-1 shadow-xs ring-2 ring-surface font-mono font-bold"
                      >
                        {formatCornerBadgeCount(totalActionablePending)}
                      </Badge>
                    )}
                  </Link>
                </NavigationMenu.Item>
              )}
            </NavigationMenu.List>
          </NavigationMenu.Root>
        </div>

        {/* User Auth & Actions Section */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <ThemeToggle />

          {userName ? (
            <div className="flex items-center gap-1 sm:gap-2">
              <StreakBadge className="hidden sm:inline-flex" />
              <NotificationBell />
              <UserDropdown />
            </div>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2">
              <Button
                variant="filled"
                size="sm"
                render={<Link href="/auth/login" />}
                className="rounded-xl text-xs font-semibold shadow-md shadow-primary/20 px-2.5 sm:px-4 py-2 whitespace-nowrap shrink-0"
              >
                {"Đăng nhập"}
              </Button>
            </div>
          )}

          {/* Mobile Hamburger Toggle Button */}
          <IconButton
            type="button"
            variant="standard"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation-menu"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden rounded-xl text-muted-foreground hover:bg-muted shrink-0"
            aria-label={mobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
          >
            {mobileMenuOpen ? (
              <X className="w-6 h-6" aria-hidden="true" />
            ) : (
              <Menu className="w-6 h-6" aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && (
        <div
          id="mobile-navigation-menu"
          className="lg:hidden border-t border-border bg-card/95 backdrop-blur-lg px-4 py-4 space-y-1.5 animate-fade-in"
        >
          <Link
            href="/courses"
            onClick={() => setMobileMenuOpen(false)}
            className={getMobileLinkClasses("/courses")}
          >
            {"Khóa học"}
          </Link>
          {userName && (
            <>
              <Link
                href="/my-learning"
                onClick={() => setMobileMenuOpen(false)}
                className={getMobileLinkClasses("/my-learning")}
              >
                {"Việc học của tôi"}
              </Link>
              <Link
                href="/forum"
                onClick={() => setMobileMenuOpen(false)}
                className={getMobileLinkClasses("/forum")}
              >
                {"Thảo luận"}
              </Link>
            </>
          )}
          {isInstructorOrAdmin && (
            <Link
              href="/instructor/courses"
              onClick={() => setMobileMenuOpen(false)}
              className={cn(
                getMobileLinkClasses("/instructor/courses"),
                "flex items-center justify-between",
              )}
            >
              <span>{"Giảng Viên"}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                Portal
              </span>
            </Link>
          )}
          {ownedOrgSlug && (
            <Link
              href={`/organizations/${ownedOrgSlug}/manage`}
              onClick={() => setMobileMenuOpen(false)}
              className={cn(
                getMobileLinkClasses("/organizations/"),
                "flex items-center justify-between",
              )}
            >
              <span>{"Tổ chức"}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                Portal
              </span>
            </Link>
          )}
          {isOrgTA && !isInstructorOrAdmin && (
            <Link
              href="/ta/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className={cn(
                getMobileLinkClasses("/ta/dashboard"),
                "flex items-center justify-between",
              )}
            >
              <span>{"Trợ giảng"}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                TA Portal
              </span>
            </Link>
          )}
          {isSuperAdmin && (
            <Link
              href="/admin/enterprise"
              onClick={() => setMobileMenuOpen(false)}
              className={cn(
                getMobileLinkClassesByActive(isAdminWorkspaceActive),
                "flex items-center justify-between",
              )}
            >
              <span className="flex items-center gap-2">
                <span>Admin</span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  Portal
                </span>
              </span>
              {totalActionablePending > 0 && (
                <Badge
                  variant="error"
                  size="large"
                  aria-label={`${totalActionablePending} mục quản trị chờ xử lý`}
                  className="font-mono font-bold"
                >
                  {formatCornerBadgeCount(totalActionablePending)}
                </Badge>
              )}
            </Link>
          )}
        </div>
      )}
    </header>
  );
}
