"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Bell, BookOpen, LogOut, Settings, ShoppingBag, Sparkles } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Menu } from "@/components/ui/Menu";
import { IdentityService } from "@/gen/identity/v1/identity_pb";
import { getAvatarDataUri } from "@/lib/avatar";
import { isOrgInstructor, isOrgTA } from "@/lib/org_permissions";
import { getRpcClient } from "@/lib/connect_client";
import { normalizeUserRole } from "@/lib/jwt";
import { useListUserPurchasesQuery, useMyOrganizationsQuery } from "@/lib/query_hooks";
import { computeSubscriptionStatus } from "@/lib/subscription";

const itemClasses =
  "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest font-medium justify-start gap-3 w-full rounded-xl px-3.5 py-2.5 my-0.5 transition-colors cursor-pointer";
const iconClasses = "w-4 h-4 text-on-surface-variant shrink-0";

export interface UserMenuProps {
  /**
   * "consumer": shown in (marketing)/(learner)/(player) — includes Plus status & Billing link.
   * "workspace": shown in (studio)/(org)/(admin)/(account) — clean operational menu without upsell banners.
   */
  variant?: "consumer" | "workspace";
}

export function UserMenu({ variant = "workspace" }: UserMenuProps) {
  const pathname = usePathname();
  const [openPath, setOpenPath] = React.useState<string | null>(null);
  const open = openPath === pathname;
  const setOpen = React.useCallback(
    (next: boolean) => setOpenPath(next ? pathname : null),
    [pathname],
  );

  const {
    userId,
    userName,
    userEmail,
    userRole,
    userAvatar,
    setAuth,
    isSuperAdmin,
    logout: handleLogout,
  } = useAuth();

  const isConsumer = variant === "consumer";

  const { data: purchasesData } = useListUserPurchasesQuery({
    enabled: Boolean(userId) && isConsumer,
  });
  const { data: myOrgs = [] } = useMyOrganizationsQuery({ enabled: Boolean(userId) });

  const ownedOrg = React.useMemo(
    () =>
      myOrgs.find((org) => {
        if (org.id === "partner_community") return false;
        const r = (org.roleInOrg || "").toUpperCase();
        return r.includes("OWNER") || r.includes("ADMIN");
      }),
    [myOrgs],
  );

  const hasOrgInstructorRole = React.useMemo(() => isOrgInstructor(myOrgs), [myOrgs]);
  const hasOrgTARole = React.useMemo(() => isOrgTA(myOrgs), [myOrgs]);

  const { daysRemaining, isPlusActive, formattedExpDate } = React.useMemo(
    () => computeSubscriptionStatus(purchasesData?.activeSubscription, purchasesData?.orders),
    [purchasesData],
  );

  React.useEffect(() => {
    if (!userId) return;
    try {
      const client = getRpcClient(IdentityService);
      client
        .getUserProfile({})
        .then((res) => {
          if (!res.user) return;
          const nextRole = res.user.role ? normalizeUserRole(String(res.user.role)) : userRole;
          const currentRole = userRole ? normalizeUserRole(String(userRole)) : null;
          const serverAvatar = res.user.avatarUrl || "";
          const nextAvatar = serverAvatar || userAvatar || "";
          if (
            nextRole !== currentRole ||
            (serverAvatar && serverAvatar !== userAvatar) ||
            (!userAvatar && nextAvatar)
          ) {
            setAuth({
              userId: res.user.id || userId,
              userName: res.user.fullName || userName,
              userEmail: res.user.email || userEmail,
              userRole: nextRole,
              userAvatar: nextAvatar,
            });
          }
        })
        .catch(() => {});
    } catch {
      // Ignore
    }
  }, [userId, userName, userEmail, userRole, userAvatar, setAuth]);

  const avatarSrc = React.useMemo(
    () => userAvatar || getAvatarDataUri(userEmail || "user"),
    [userAvatar, userEmail],
  );

  const displayUserName = React.useMemo(() => {
    if (!userName) return "";
    return userName.replace(/\s*\([^)]*\)/g, "").trim();
  }, [userName]);

  const roleLabel = React.useMemo(() => {
    if (isSuperAdmin) return "Quản trị viên hệ thống";
    const r = String(userRole || "").toUpperCase();
    if (r === "2" || r.includes("INSTRUCTOR")) return "Giảng viên";
    if (ownedOrg) return "Quản trị viên Tổ chức";
    if (hasOrgInstructorRole) return "Giảng viên Tổ chức";
    if (hasOrgTARole || r === "TA" || r.includes("TA")) return "Trợ giảng";
    return "Học viên";
  }, [userRole, isSuperAdmin, ownedOrg, hasOrgInstructorRole, hasOrgTARole]);

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <Menu.Trigger
        id="user-menu-trigger"
        className="relative inline-flex items-center justify-center size-9 rounded-full overflow-hidden outline-none ring-1 ring-outline-variant hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-ring transition cursor-pointer shrink-0 bg-primary-container"
        aria-label={displayUserName || "Tài khoản người dùng"}
      >
        <Image
          src={avatarSrc}
          alt={displayUserName || "Tài khoản người dùng"}
          width={36}
          height={36}
          unoptimized
          className="block size-full object-cover pointer-events-none"
        />
      </Menu.Trigger>

      <Menu.Content
        sideOffset={12}
        align="end"
        className="w-72 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain p-2 rounded-2xl bg-card border border-outline-variant shadow-xl"
      >
        {/* Profile Identity Header */}
        <div className="flex items-center gap-3 px-3 py-2.5 mb-1.5 border-b border-outline-variant/40">
          <Image
            src={avatarSrc}
            alt={displayUserName}
            width={44}
            height={44}
            unoptimized
            className="size-11 rounded-full bg-primary-container object-cover ring-2 ring-primary/20 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p
              title={displayUserName}
              className="text-sm font-bold text-on-surface truncate leading-tight"
            >
              {displayUserName}
            </p>
            <p
              title={userEmail ?? undefined}
              className="text-xs text-on-surface-variant truncate leading-tight mt-0.5"
            >
              {userEmail}
            </p>
            <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
              <Badge
                size="sm"
                variant="secondary"
                className="max-w-full truncate px-2.5 py-0.5 text-xs font-semibold bg-primary/15 text-primary border border-primary/25"
              >
                {roleLabel}
              </Badge>
              {isConsumer && isPlusActive && (
                <Badge
                  size="sm"
                  variant="secondary"
                  className="px-2 py-0.5 text-xs font-bold uppercase tracking-wider bg-primary/15 text-primary border border-primary/25 gap-1"
                >
                  <Sparkles className="size-2.5 text-primary shrink-0" aria-hidden="true" />
                  <span>PLUS</span>
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* Consumer-only Plus banner */}
        {isConsumer &&
          (isPlusActive ? (
            <div className="mx-1 my-1.5 p-3 rounded-xl bg-primary-container/20 border border-primary/20 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                  <Sparkles className="size-4 text-primary" aria-hidden="true" />
                  <span>LMS AI Plus</span>
                </div>
                <Badge size="sm" variant="success" className="font-bold">
                  Đang hoạt động
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Còn <strong className="text-foreground font-semibold">{daysRemaining}</strong> ngày
                (đến {formattedExpDate})
              </p>
              <Link
                href="/billing?tab=orders"
                onClick={() => setOpen(false)}
                className="mt-0.5 text-center text-xs font-bold text-primary-foreground bg-primary hover:bg-primary-hover px-3 py-1.5 rounded-lg transition-colors"
              >
                Quản lý gói Plus
              </Link>
            </div>
          ) : (
            <div className="mx-1 my-1.5 p-3 rounded-xl bg-surface-container-high border border-outline-variant/40 flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                <span>LMS AI Plus</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Học không giới hạn các khóa học & nhận chứng chỉ xác minh.
              </p>
              <Link
                href="/billing?tab=orders"
                onClick={() => setOpen(false)}
                className="mt-0.5 text-center text-xs font-bold text-primary-foreground bg-primary hover:bg-primary-hover px-3 py-1.5 rounded-lg transition-colors"
              >
                Nâng cấp Plus ngay
              </Link>
            </div>
          ))}

        {isConsumer && (
          <>
            <Menu.Item
              render={<Link href="/my-learning" />}
              onClick={() => setOpen(false)}
              className={itemClasses}
            >
              <BookOpen aria-hidden="true" className={iconClasses} />
              <span>Việc học của tôi</span>
            </Menu.Item>
            <Menu.Item
              render={<Link href="/billing?tab=orders" />}
              onClick={() => setOpen(false)}
              className={itemClasses}
            >
              <ShoppingBag aria-hidden="true" className={iconClasses} />
              <span>Thanh toán & Học bổng</span>
            </Menu.Item>
          </>
        )}

        <Menu.Item
          render={<Link href="/notifications" />}
          onClick={() => setOpen(false)}
          className={itemClasses}
        >
          <Bell aria-hidden="true" className={iconClasses} />
          <span>Trung tâm thông báo</span>
        </Menu.Item>

        <Menu.Item
          render={<Link href="/settings" />}
          onClick={() => setOpen(false)}
          className={itemClasses}
        >
          <Settings aria-hidden="true" className={iconClasses} />
          <span>Cài đặt tài khoản</span>
        </Menu.Item>

        <Menu.Separator className="my-1 h-px bg-outline-variant/40" />

        <Menu.Item
          onClick={() => {
            setOpen(false);
            handleLogout();
          }}
          className="text-error hover:bg-error-container/40 cursor-pointer px-3.5 py-2.5 text-sm font-medium justify-start gap-3 w-full rounded-xl my-0.5 transition-colors"
        >
          <LogOut aria-hidden="true" className="size-4 text-error shrink-0" />
          <span>Đăng xuất</span>
        </Menu.Item>
      </Menu.Content>
    </Menu>
  );
}
