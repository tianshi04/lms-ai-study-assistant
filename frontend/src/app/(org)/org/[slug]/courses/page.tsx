"use client";

import { use, Suspense } from "react";
import Link from "next/link";
import { BookOpen, Plus } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { canCreateCourseInOrg } from "@/lib/org_permissions";
import { Button } from "@/components/ui/Button";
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
  const canCreateCourse = isSuperAdmin || canCreateCourseInOrg(currentOrg);
  const createCourseHref = `/studio/courses/new?org=${encodeURIComponent(currentOrg?.id || slug)}`;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
            <BookOpen className="size-6 text-primary" aria-hidden="true" />
            <span>Khóa học &amp; Phê duyệt Xuất bản</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Theo dõi chất lượng và kiểm duyệt các khóa học thuộc tổ chức{" "}
            <strong>{currentOrg?.name || slug}</strong>.
          </p>
        </div>

        {canCreateCourse && (
          <Button
            variant="filled"
            size="sm"
            render={<Link href={createCourseHref} />}
            className="gap-1.5 self-start sm:self-auto shrink-0"
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Tạo khóa học mới</span>
          </Button>
        )}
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
