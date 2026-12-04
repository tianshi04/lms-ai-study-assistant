"use client";

import { use, Suspense } from "react";
import { BookOpen } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { OrgCoursesQualityTab } from "../components/OrgCoursesQualityTab";

function OrgCoursesContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const { isSuperAdmin } = useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery();
  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const roleUpper = (currentOrg?.roleInOrg || "").toUpperCase();
  const isOwnerOrAdmin = isSuperAdmin || roleUpper.includes("OWNER") || roleUpper.includes("ADMIN");

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <BookOpen className="w-6 h-6 text-primary" aria-hidden="true" />
          <span>Khóa học &amp; Phê duyệt Xuất bản</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Theo dõi chất lượng và kiểm duyệt các khóa học thuộc tổ chức{" "}
          <strong>{currentOrg?.name || slug}</strong>.
        </p>
      </div>

      <Surface variant="low" shape="2xl" className="p-6">
        <OrgCoursesQualityTab organizationId={slug} isOwnerOrAdmin={isOwnerOrAdmin} />
      </Surface>
    </main>
  );
}

export default function OrgCoursesPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <OrgCoursesContent params={params} />
    </Suspense>
  );
}
