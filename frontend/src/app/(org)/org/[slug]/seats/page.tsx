"use client";

import { use, Suspense } from "react";
import { KeyRound } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { OrgSeatHoldersTab } from "../components/OrgSeatHoldersTab";

function OrgSeatsContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { isSuperAdmin } = useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery();
  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const roleUpper = (currentOrg?.roleInOrg || "").toUpperCase();
  const isOwnerOrAdmin = isSuperAdmin || roleUpper.includes("OWNER") || roleUpper.includes("ADMIN");
  const orgName = currentOrg?.name || slug;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <KeyRound className="w-6 h-6 text-primary" aria-hidden="true" />
          <span>Quản lý Suất học Enterprise (Seat Licenses)</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Cấp phát, theo dõi tỷ lệ sử dụng và thu hồi suất học của tổ chức{" "}
          <strong>{orgName}</strong>.
        </p>
      </div>

      <Surface variant="low" shape="2xl" className="p-6">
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
