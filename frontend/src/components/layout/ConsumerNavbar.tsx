"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Menu, X } from "lucide-react";
import { LearningService } from "@/gen/learning/v1/learning_pb";
import { CertificateService } from "@/gen/certificate/v1/certificate_pb";
import { getRpcClient } from "@/lib/connect_client";
import { useAuth } from "@/components/providers/AuthProvider";
import { ThemeToggle } from "@/components/providers/ThemeToggle";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { StreakBadge } from "@/components/player/StreakBadge";
import { WorkspaceSwitcher } from "@/components/layout/WorkspaceSwitcher";
import { UserMenu } from "@/components/layout/UserMenu";
import { GoogleOneTapPrompt } from "@/components/auth/GoogleOneTapPrompt";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { NavigationMenu } from "@/components/ui/NavigationMenu";
import { cn } from "@/lib/utils";

const GUEST_NAV_ITEMS = [
  { href: "/courses", label: "Khám phá khóa học" },
  { href: "/partners", label: "Đối tác đào tạo" },
];

const AUTHENTICATED_NAV_ITEMS = [
  { href: "/my-learning", label: "Việc học của tôi" },
  { href: "/courses", label: "Khám phá" },
  { href: "/forum", label: "Thảo luận" },
  { href: "/billing", label: "Thanh toán & Học bổng" },
];

export function ConsumerNavbar() {
  const { userName, isAuthenticated } = useAuth();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [mobileOpenPath, setMobileOpenPath] = React.useState<string | null>(null);

  const prefetchMyLearningData = () => {
    if (!isAuthenticated) return;
    void queryClient.prefetchQuery({
      queryKey: ["myEnrolledCourses"],
      queryFn: async () => {
        const client = getRpcClient(LearningService);
        const res = await client.listMyEnrolledCourses({});
        return res.courses || [];
      },
    });
    void queryClient.prefetchQuery({
      queryKey: ["myCertificates"],
      queryFn: async () => {
        const client = getRpcClient(CertificateService);
        const res = await client.listMyCertificates({});
        return res.certificates || [];
      },
      staleTime: 5 * 60 * 1000,
    });
  };
  const mobileMenuOpen = mobileOpenPath === pathname;
  const setMobileMenuOpen = (next: boolean) => setMobileOpenPath(next ? pathname : null);
  const [isScrolled, setIsScrolled] = React.useState(false);

  React.useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 10);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const navItems = isAuthenticated ? AUTHENTICATED_NAV_ITEMS : GUEST_NAV_ITEMS;
  const brandHref = isAuthenticated ? "/my-learning" : "/";

  const isActive = (path: string) => {
    if (!pathname) return false;
    if (path === "/") return pathname === "/";
    return pathname === path || pathname.startsWith(`${path}/`);
  };

  const getLinkClasses = (path: string) =>
    cn(
      "relative px-3.5 py-2 rounded-full transition-colors text-sm font-medium whitespace-nowrap",
      isActive(path)
        ? "text-on-secondary-container font-bold bg-secondary-container shadow-2xs"
        : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/60",
    );

  return (
    <header
      className={cn(
        "sticky top-0 z-sticky transition-colors duration-m3-medium-2 ease-m3-emphasized",
        isScrolled
          ? "bg-surface-container/90 backdrop-blur-md border-b border-outline-variant shadow-xs"
          : "bg-surface border-b border-transparent",
      )}
    >
      {!userName && <GoogleOneTapPrompt />}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 lg:gap-6 min-w-0">
          <BrandLogo size="md" href={brandHref} />

          <NavigationMenu.Root className="hidden lg:flex items-center">
            <NavigationMenu.List className="gap-1 whitespace-nowrap">
              {navItems.map((item) => (
                <NavigationMenu.Item key={item.href}>
                  <Link
                    href={item.href}
                    onMouseEnter={item.href === "/my-learning" ? prefetchMyLearningData : undefined}
                    onFocus={item.href === "/my-learning" ? prefetchMyLearningData : undefined}
                    className={getLinkClasses(item.href)}
                  >
                    {item.label}
                  </Link>
                </NavigationMenu.Item>
              ))}
            </NavigationMenu.List>
          </NavigationMenu.Root>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isAuthenticated ? (
            <>
              <WorkspaceSwitcher currentPlane="learner" />
              <ThemeToggle />
              <StreakBadge className="hidden sm:inline-flex" />
              <NotificationBell />
              <UserMenu variant="consumer" />
            </>
          ) : (
            <>
              <ThemeToggle />
              <Button
                variant="filled"
                size="sm"
                render={<Link href="/auth/login" />}
                className="rounded-xl text-xs font-semibold shadow-md shadow-primary/20 px-3 sm:px-4 py-2 whitespace-nowrap shrink-0"
              >
                Đăng nhập
              </Button>
            </>
          )}

          <IconButton
            type="button"
            variant="standard"
            aria-expanded={mobileMenuOpen}
            aria-controls="consumer-mobile-nav"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden rounded-xl text-muted-foreground hover:bg-muted shrink-0"
            aria-label={mobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"}
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </IconButton>
        </div>
      </div>

      {mobileMenuOpen && (
        <div
          id="consumer-mobile-nav"
          className="lg:hidden border-t border-outline-variant bg-surface-container/95 backdrop-blur-lg px-4 py-4 space-y-1.5 animate-fade-in"
        >
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className={cn("block px-4 py-2.5 rounded-full text-sm", getLinkClasses(item.href))}
            >
              {item.label}
            </Link>
          ))}
        </div>
      )}
    </header>
  );
}
