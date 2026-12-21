"use client";

import { use, Suspense } from "react";
import Link from "next/link";
import { KeyRound, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { canViewOrgAnalytics, formatOrgRoleLabel, isOrgOwner } from "@/lib/org_permissions";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { OrgSeatHoldersTab } from "../components/OrgSeatHoldersTab";

function OrgSeatsContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { isSuperAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: myOrgsLoading } = useMyOrganizationsQuery();
  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const isOwnerOrAdmin = isSuperAdmin || isOrgOwner(currentOrg);
  const canViewAnalytics = isSuperAdmin || canViewOrgAnalytics(currentOrg);
  const orgName = currentOrg?.name || slug;

  if (!canViewAnalytics && myOrgsLoading) {
    return (
      <div className="py-20 flex items-center justify-center text-muted-foreground gap-2">
        <Progress.Circular size="sm" />
        <span className="text-sm">Đang kiểm tra quyền truy cập tổ chức…</span>
      </div>
    );
  }

  if (!canViewAnalytics) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <Surface variant="low" shape="2xl" padding="lg" className="max-w-xl mx-auto">
          <div className="py-4 text-center space-y-4">
            <div className="size-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
              <ShieldAlert className="size-7" aria-hidden="true" />
            </div>
            <h2 className="text-base font-bold text-foreground">
              Không có quyền xem Suất học Enterprise
            </h2>
            <p className="text-xs text-muted-foreground">
              Bạn đang ở vai trò <strong>{formatOrgRoleLabel(currentOrg?.roleInOrg)}</strong>. Chỉ
              Chủ sở hữu và Giảng viên Tổ chức mới có quyền xem danh sách suất học tài trợ.
            </p>
            <Button variant="filled" size="sm" render={<Link href={`/org/${slug}`} />}>
              Quay lại Tổng quan
            </Button>
          </div>
        </Surface>
      </main>
    );
  }

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <KeyRound className="size-6 text-primary" aria-hidden="true" />
          <span>Quản lý Suất học Enterprise (Seat Licenses)</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Cấp phát, theo dõi tỷ lệ sử dụng và thu hồi suất học áp dụng cho các khóa học do{" "}
          <strong>{orgName}</strong> phát hành.
        </p>
      </div>

      <Surface variant="low" shape="2xl" padding="md">
        <OrgSeatHoldersTab
          organizationId={slug}
          organizationName={orgName}
          isOwnerOrAdmin={isOwnerOrAdmin}
        />
      </Surface>
    </main>
  );
}

export default function OrgSeatsPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <OrgSeatsContent params={params} />
    </Suspense>
  );
}
