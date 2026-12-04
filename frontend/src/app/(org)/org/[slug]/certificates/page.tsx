"use client";

import { use, Suspense } from "react";
import { Award } from "lucide-react";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { OrgCertificatesTab } from "../components/OrgCertificatesTab";

function OrgCertificatesContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { data: myOrgs = [] } = useMyOrganizationsQuery();
  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <Award className="w-6 h-6 text-primary" aria-hidden="true" />
          <span>Chứng chỉ Đã Cấp</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Danh sách chứng chỉ xác minh OpenBadges đã phát hành dưới thương hiệu{" "}
          <strong>{currentOrg?.name || slug}</strong>.
        </p>
      </div>

      <Surface variant="low" shape="2xl" className="p-6">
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
