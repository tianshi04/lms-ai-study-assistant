"use client";

import { SpecializationsTab } from "@/app/(studio)/studio/courses/components/SpecializationsTab";
import { useAuth } from "@/components/providers/AuthProvider";
import { useMyOrganizationsQuery } from "@/lib/query_hooks";
import { isOrgCourseCreator } from "@/lib/org_permissions";

export default function StudioSpecializationsPage() {
  const { isAuthenticated, isInstructorOrAdmin } = useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const canManageSpecializations = isInstructorOrAdmin || isOrgCourseCreator(myOrgs);

  return (
    <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20">
      <SpecializationsTab isInstructorOrAdmin={canManageSpecializations} />
    </main>
  );
}
