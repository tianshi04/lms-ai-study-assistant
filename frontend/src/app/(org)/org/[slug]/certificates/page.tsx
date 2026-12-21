"use client";

import { use, Suspense } from "react";
import Link from "next/link";
import { Award, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { canViewOrgAnalytics, formatOrgRoleLabel } from "@/lib/org_permissions";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { OrgCertificatesTab } from "../components/OrgCertificatesTab";

function OrgCertificatesContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { isSuperAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: myOrgsLoading } = useMyOrganizationsQuery();
  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const canViewAnalytics = isSuperAdmin || canViewOrgAnalytics(currentOrg);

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
              Không có quyền xem chứng chỉ tổ chức
            </h2>
            <p className="text-xs text-muted-foreground">
              Bạn đang ở vai trò <strong>{formatOrgRoleLabel(currentOrg?.roleInOrg)}</strong>. Chỉ
              Chủ sở hữu và Giảng viên Tổ chức mới có quyền tra cứu danh sách chứng chỉ đã cấp.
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
          <Award className="size-6 text-primary" aria-hidden="true" />
          <span>Chứng chỉ Đã Cấp</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Danh sách chứng chỉ xác minh OpenBadges đã phát hành dưới thương hiệu{" "}
          <strong>{currentOrg?.name || slug}</strong>.
        </p>
      </div>

      <Surface variant="low" shape="2xl" padding="md">
        <OrgCertificatesTab organizationId={slug} />
      </Surface>
    </main>
  );
}

export default function OrgCertificatesPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <OrgCertificatesContent params={params} />
    </Suspense>
  );
}
