"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Bell, KeyRound, Shield, User } from "lucide-react";
import { create } from "@bufbuild/protobuf";
import { NotificationPreferencesSchema } from "@/gen/notification/v1/notification_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useMyOrganizationsQuery,
  useNotificationPreferencesQuery,
  useUpdateNotificationPreferencesMutation,
} from "@/lib/query_hooks";
import { isOrgCourseCreator, isOrgInstructor, isOrgTA } from "@/lib/org_permissions";
import { getAvatarDataUri } from "@/lib/avatar";
import { Tabs } from "@/components/ui/Tabs";
import { Surface } from "@/components/ui/Surface";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";
import { usePageAction } from "@/lib/ai_page_actions";

function NotificationPreferencesPanel() {
  const toast = useToast();
  const { data: prefs, isLoading } = useNotificationPreferencesQuery();
  const updateMutation = useUpdateNotificationPreferencesMutation();

  const [optimistic, setOptimistic] = useState<{
    enableInApp?: boolean;
    enableEmail?: boolean;
    enableAcademicReminders?: boolean;
    enableCommunityReplies?: boolean;
    enableAnnouncements?: boolean;
  }>({});

  if (isLoading) {
    return (
      <div className="py-12 flex items-center justify-center gap-3 text-muted-foreground">
        <Progress.Circular size="sm" />
        <span className="text-sm">Đang tải tùy chọn thông báo…</span>
      </div>
    );
  }

  const state = {
    enableInApp: optimistic.enableInApp ?? prefs?.enableInApp ?? true,
    enableEmail: optimistic.enableEmail ?? prefs?.enableEmail ?? true,
    enableAcademicReminders:
      optimistic.enableAcademicReminders ?? prefs?.enableAcademicReminders ?? true,
    enableCommunityReplies:
      optimistic.enableCommunityReplies ?? prefs?.enableCommunityReplies ?? true,
    enableAnnouncements: optimistic.enableAnnouncements ?? prefs?.enableAnnouncements ?? true,
  };

  const handleToggle = async (key: keyof typeof state, checked: boolean) => {
    if (updateMutation.isPending) return;
    const previousValue = state[key];
    const nextState = { ...state, [key]: checked };
    setOptimistic((prev) => ({ ...prev, [key]: checked }));
    try {
      await updateMutation.mutateAsync(create(NotificationPreferencesSchema, nextState));
      toast.success("Đã lưu tùy chọn thông báo!");
    } catch (err: unknown) {
      setOptimistic((prev) => ({ ...prev, [key]: previousValue }));
      toast.error(err instanceof Error ? err.message : "Không thể cập nhật tùy chọn thông báo.");
    }
  };

  const rows: {
    key: keyof typeof state;
    label: string;
    description: string;
  }[] = [
    {
      key: "enableInApp",
      label: "Thông báo trong ứng dụng",
      description: "Hiển thị thông báo mới trực tiếp trên thanh chuông thông báo.",
    },
    {
      key: "enableAcademicReminders",
      label: "Nhắc nhở tiến độ & Kết quả học tập",
      description: "Điểm bài kiểm tra, bài tập chấm chéo, chứng chỉ và nhắc nhở từ giảng viên.",
    },
    {
      key: "enableCommunityReplies",
      label: "Phản hồi trên Diễn đàn & Hỏi đáp",
      description: "Nhận thông báo khi có người trả lời hoặc ghim câu hỏi của bạn.",
    },
    {
      key: "enableAnnouncements",
      label: "Thông báo lớp học & Hệ thống",
      description: "Các bản tin thông báo từ giảng viên và quản trị viên hệ thống.",
    },
    {
      key: "enableEmail",
      label: "Thông báo qua Email",
      description: "Gửi bản sao các cập nhật quan trọng về hộp thư cá nhân.",
    },
  ];

  return (
    <Surface variant="low" shape="2xl" className="p-6 space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-foreground">Tùy chọn kênh thông báo</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Chủ động bật hoặc tắt từng nhóm thông báo phù hợp với lịch học và làm việc của bạn.
        </p>
      </div>

      <div className="divide-y divide-border">
        {rows.map((row) => (
          <div key={row.key} className="py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">{row.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{row.description}</p>
            </div>
            <Switch
              checked={state[row.key]}
              onCheckedChange={(checked) => handleToggle(row.key, checked)}
              aria-label={row.label}
            />
          </div>
        ))}
      </div>
    </Surface>
  );
}

const VALID_SETTINGS_TABS = new Set(["profile", "notifications", "security"]);

function AccountSettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab") || "profile";
  const activeTab = VALID_SETTINGS_TABS.has(rawTab) ? rawTab : "profile";

  const { isAuthenticated, userName, userEmail, userAvatar, isInstructorOrAdmin, isSuperAdmin } =
    useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const canConfigureInstructorProfile = isInstructorOrAdmin || isOrgCourseCreator(myOrgs);
  const avatarSrc = userAvatar || getAvatarDataUri(userEmail || "user");

  const hasOwnedOrg = myOrgs.some((org) => {
    if (org.id === "partner_community" || org.slug === "partner_community") return false;
    const status = (org.status || "ACTIVE").trim().toUpperCase();
    if (status !== "ACTIVE") return false;
    const r = (org.roleInOrg || "").toUpperCase();
    return r.includes("OWNER") || r.includes("ADMIN");
  });

  const roleLabel = isSuperAdmin
    ? "Quản trị viên hệ thống"
    : isInstructorOrAdmin
      ? "Giảng viên"
      : hasOwnedOrg
        ? "Quản trị viên Tổ chức"
        : isOrgInstructor(myOrgs)
          ? "Giảng viên Tổ chức"
          : isOrgTA(myOrgs)
            ? "Trợ giảng"
            : "Học viên";

  const handleTabChange = (value: string) => {
    const next = VALID_SETTINGS_TABS.has(value) ? value : "profile";
    router.replace(next === "profile" ? "/settings" : `/settings?tab=${next}`, { scroll: false });
  };

  usePageAction({
    id: "switch-settings-tab",
    label: "Chuyển tab trong Cài đặt tài khoản",
    policy: "auto",
    paramsHint: "profile | notifications | security",
    run: (value) => {
      const normalized = (value ?? "").trim().toLowerCase();
      if (normalized === "notifications" || normalized.includes("thông báo")) {
        handleTabChange("notifications");
        return "Đã chuyển sang tab Tùy chọn thông báo.";
      }
      if (normalized === "security" || normalized.includes("bảo mật")) {
        handleTabChange("security");
        return "Đã chuyển sang tab Bảo mật.";
      }
      handleTabChange("profile");
      return "Đã chuyển sang tab Hồ sơ cá nhân.";
    },
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
          Cài đặt tài khoản
        </h1>
        <p className="text-sm text-muted-foreground">
          Quản lý hồ sơ định danh, tùy chọn thông báo và bảo mật đăng nhập.
        </p>
      </div>

      <Tabs.Root value={activeTab} onValueChange={(v) => handleTabChange(String(v))}>
        <Tabs.List className="mb-6 flex-wrap max-w-full">
          <Tabs.Tab value="profile" className="gap-2">
            <User className="size-4" aria-hidden="true" />
            <span>Hồ sơ cá nhân</span>
          </Tabs.Tab>
          <Tabs.Tab value="notifications" className="gap-2">
            <Bell className="size-4" aria-hidden="true" />
            <span>Tùy chọn thông báo</span>
          </Tabs.Tab>
          <Tabs.Tab value="security" className="gap-2">
            <Shield className="size-4" aria-hidden="true" />
            <span>Bảo mật &amp; Đăng nhập</span>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="profile">
          <Surface variant="low" shape="2xl" className="p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <Image
                src={avatarSrc}
                alt={userName || "Ảnh đại diện"}
                width={72}
                height={72}
                unoptimized
                className="size-18 rounded-2xl bg-primary-container object-cover ring-2 ring-primary/20 shrink-0"
              />
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-extrabold text-foreground truncate">
                    {userName || "Người dùng"}
                  </h2>
                  <Badge size="sm" variant="secondary">
                    {roleLabel}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground truncate">{userEmail}</p>
              </div>
            </div>

            <div className="pt-4 border-t border-border flex flex-wrap items-center gap-3">
              {canConfigureInstructorProfile && (
                <Button variant="tonal" size="sm" render={<Link href="/studio/settings" />}>
                  Cấu hình Học hàm &amp; Chữ ký Giảng viên
                </Button>
              )}
              <Button variant="outlined" size="sm" render={<Link href="/billing?tab=redeem" />}>
                <KeyRound className="size-4" aria-hidden="true" />
                <span>Kích hoạt Mã Doanh nghiệp</span>
              </Button>
            </div>
          </Surface>
        </Tabs.Panel>

        <Tabs.Panel value="notifications">
          <NotificationPreferencesPanel />
        </Tabs.Panel>

        <Tabs.Panel value="security">
          <Surface variant="low" shape="2xl" className="p-6 space-y-4" data-ai-private="true">
            <h2 className="text-lg font-extrabold text-foreground">
              Mật khẩu &amp; Xác thực Google
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-2xl">
              Tài khoản được bảo vệ bằng phiên đăng nhập HttpOnly Cookie và xác thực hai lớp qua
              Google OAuth 2.0. Để đặt lại hoặc thiết lập mật khẩu dự phòng mới, hãy sử dụng luồng
              xác minh chính chủ qua Google.
            </p>
            <div className="pt-2">
              <Button variant="outlined" size="sm" render={<Link href="/auth/forgot-password" />}>
                Đặt lại / Tạo mật khẩu dự phòng
              </Button>
            </div>
          </Surface>
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}

export default function AccountSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 flex items-center justify-center gap-3 text-muted-foreground">
          <Progress.Circular size="sm" />
          <span className="text-sm">Đang tải cài đặt tài khoản…</span>
        </div>
      }
    >
      <AccountSettingsContent />
    </Suspense>
  );
}
