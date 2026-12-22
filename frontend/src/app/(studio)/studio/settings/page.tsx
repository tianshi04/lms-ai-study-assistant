"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { UserRole } from "@/gen/identity/v1/identity_pb";
import {
  useMyOrganizationsQuery,
  useUserProfileQuery,
  useUpdateInstructorProfileMutation,
} from "@/lib/query_hooks";
import { isOrgCourseCreator } from "@/lib/org_permissions";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { Input } from "@/components/ui/Input";
import { SignatureUploadField } from "@/components/ui/SignatureUploadField";
import { Avatar } from "@/components/ui/Avatar";
import { Progress } from "@/components/ui/Progress";
import { Badge } from "@/components/ui/Badge";

import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/ui/Toast";
import { Check, Settings } from "lucide-react";
import { parsePageActionPayload, usePageAction } from "@/lib/ai_page_actions";

export default function InstructorProfilePage() {
  const router = useRouter();
  const toast = useToast();
  const { isAuthenticated, userId: authUserId, isInstructorOrAdmin } = useAuth();
  const userId = authUserId || "";
  const { data: myOrgs = [], isLoading: orgsLoading } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const canManageInstructorProfile = isInstructorOrAdmin || isOrgCourseCreator(myOrgs);

  const {
    data: userProfile,
    isLoading: profileLoading,
    refetch: refetchProfile,
  } = useUserProfileQuery(userId);

  const updateMutation = useUpdateInstructorProfileMutation();

  const [titleInput, setTitleInput] = useState<string | null>(null);
  const [signatureInput, setSignatureInput] = useState<string | null>(null);
  const [signatureImgError, setSignatureImgError] = useState(false);

  const title = titleInput ?? userProfile?.title ?? "";
  const signatureImageUrl = signatureInput ?? userProfile?.signatureImageUrl ?? "";

  usePageAction({
    id: "update-instructor-title",
    label: "Cập nhật học hàm / chức danh giảng viên",
    policy: "confirm",
    risk: "write",
    paramsHint: "fields: [{ key: 'title', label: 'Học hàm / Chức danh' }]",
    enabled: Boolean(canManageInstructorProfile && !profileLoading && !updateMutation.isPending),
    run: async (value) => {
      const parsed = parsePageActionPayload(value);
      const nextTitle = (parsed.fields.title ?? parsed.raw).trim();
      if (!nextTitle) return "Vui lòng nhập học hàm hoặc chức danh mới.";
      await updateMutation.mutateAsync({
        title: nextTitle,
        signatureImageUrl,
      });
      await refetchProfile();
      setTitleInput(null);
      toast.success("Đã cập nhật học hàm giảng viên thành công!");
      return `Đã cập nhật học hàm thành "${nextTitle}".`;
    },
  });

  if (profileLoading || (!isInstructorOrAdmin && orgsLoading)) {
    return (
      <main className="flex items-center justify-center min-h-[60vh]">
        <div className="flex items-center space-x-3 text-muted-foreground">
          <Progress.Circular size="sm" />
          <span aria-live="polite">Đang tải thông tin hồ sơ…</span>
        </div>
      </main>
    );
  }

  if (!canManageInstructorProfile) {
    return (
      <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <Surface
          variant="low"
          shape="2xl"
          className="max-w-md mx-auto p-8 text-center bg-destructive/10 border-destructive/30"
        >
          <h1 className="text-xl font-bold text-destructive mb-2">Từ chối truy cập</h1>
          <p className="text-muted-foreground text-sm">
            Trang này chỉ dành cho Giảng viên thiết lập học hàm và chữ ký tay điện tử.
          </p>
          <Button onClick={() => router.push("/")} className="mt-4" variant="outlined">
            Về trang chủ
          </Button>
        </Surface>
      </main>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      await updateMutation.mutateAsync({
        title,
        signatureImageUrl,
      });
      await refetchProfile();
      setTitleInput(null);
      setSignatureInput(null);
      toast.success("Cập nhật chức danh và chữ ký tay điện tử thành công!");
    } catch (err: unknown) {
      const msg = (err as Error).message || "Cập nhật thất bại";
      toast.error(msg);
    }
  };

  return (
    <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5 min-w-0">
      {/* Compact Studio Header */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Settings className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground tracking-tight">
              Hồ sơ Giảng viên &amp; Chữ ký Điện tử
            </h1>
          </div>
          <p className="text-xs text-muted-foreground">
            Chức danh khoa học và chữ ký tay điện tử sẽ tự động hiển thị trên chứng chỉ cấp cho học
            viên hoàn thành khóa học.
          </p>
        </div>
      </div>

      {/* Main Profile Form */}
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* User General Info Surface (Read-only) */}
        <Surface variant="low" shape="2xl" className="p-6 flex items-center gap-5">
          <Avatar
            name={userProfile?.fullName || "Giảng viên"}
            src={userProfile?.avatarUrl}
            size="lg"
          />
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-foreground">{userProfile?.fullName}</h2>
            <p className="text-xs text-muted-foreground">{userProfile?.email}</p>
            <Badge variant="primary" size="sm">
              {userProfile?.role === UserRole.INSTRUCTOR ? "Giảng viên" : "Quản trị viên / Nhân sự"}
            </Badge>
          </div>
        </Surface>

        {/* Academic Title & Signature Form */}
        <Surface variant="container" shape="2xl" className="p-6 sm:p-8 space-y-6">
          <div>
            <label
              htmlFor="academicTitle"
              className="block text-sm font-semibold text-muted-foreground mb-1.5"
            >
              Chức danh khoa học &amp; Học vị
            </label>
            <Input
              id="academicTitle"
              type="text"
              value={title}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="VD: PGS.TS, GS.TS, Giảng viên chính, Thạc sĩ Khoa học Máy tính"
            />
            <p className="text-xs text-muted-foreground mt-1">
              Chức danh này sẽ xuất hiện bên dưới họ tên của bạn trên tất cả Giấy chứng nhận hoàn
              thành khóa học.
            </p>
          </div>

          <div>
            <label
              htmlFor="signatureImageUrl"
              className="block text-sm font-semibold text-muted-foreground mb-1.5"
            >
              Ảnh Chữ ký tay Điện tử (PNG / SVG nền trong suốt)
            </label>
            <SignatureUploadField
              id="signatureImageUrl"
              value={signatureImageUrl}
              onChange={(url) => {
                setSignatureInput(url);
                setSignatureImgError(false);
              }}
            />
            <p className="text-xs text-muted-foreground mt-1">
              Khuyến nghị tải lên ảnh dạng nét mực chữ ký tay trên nền trong suốt (PNG/SVG) để hiển
              thị sắc nét nhất trên chứng chỉ.
            </p>
          </div>

          {/* Signature Preview Card */}
          {signatureImageUrl && (
            <Surface variant="low" shape="2xl" className="p-4 bg-muted space-y-3">
              <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">
                Xem trước Chữ ký hiển thị trên Giấy chứng nhận:
              </p>
              <div className="flex items-center space-x-6">
                <div className="p-3 bg-card rounded-xl border border-border inline-flex items-center justify-center min-w-35 min-h-14">
                  {signatureImgError ? (
                    <span className="text-xs text-muted-foreground px-2 text-center">
                      Không thể tải ảnh chữ ký
                    </span>
                  ) : (
                    <Image
                      src={signatureImageUrl}
                      alt="Mẫu chữ ký"
                      width={140}
                      height={56}
                      className="h-14 object-contain dark:invert dark:brightness-90"
                      onError={() => setSignatureImgError(true)}
                      unoptimized
                    />
                  )}
                </div>
                <div className="space-y-0.5">
                  <p className="font-bold text-foreground text-base font-serif italic">
                    {userProfile?.fullName}
                  </p>
                  {title && <p className="text-xs text-muted-foreground font-medium">{title}</p>}
                  <p className="text-xs text-muted-foreground">Giảng viên Xác nhận</p>
                </div>
              </div>
            </Surface>
          )}
        </Surface>

        {/* Submit Actions */}
        <div className="flex items-center justify-end pt-2">
          <Button
            type="submit"
            disabled={updateMutation.isPending}
            className="bg-primary hover:bg-primary-hover text-primary-foreground font-semibold px-6 py-2.5 text-sm shadow-sm flex items-center gap-2"
          >
            <Check className="size-4" aria-hidden="true" />
            Lưu Hồ sơ Giảng viên
          </Button>
        </div>
      </form>
    </main>
  );
}
