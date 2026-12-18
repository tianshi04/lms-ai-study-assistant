"use client";

import { Suspense } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { InstructorDashboard } from "@/components/dashboard/InstructorDashboard";
import { useInstructorCoursesQuery, useMyOrganizationsQuery } from "@/lib/query_hooks";
import { hasOrgTeachingRole } from "@/lib/org_permissions";

function DashboardContent() {
  const { userName, isAuthenticated, isInstructorOrAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: orgsLoading } = useMyOrganizationsQuery({
    enabled: isAuthenticated && !isInstructorOrAdmin,
  });
  const { data: courses = [], isLoading } = useInstructorCoursesQuery(50, {
    enabled: isAuthenticated,
    retry: false,
  });

  const canAccessStudio = isInstructorOrAdmin || hasOrgTeachingRole(myOrgs) || courses.length > 0;

  if (!canAccessStudio && !isLoading && !orgsLoading) {
    return null;
  }

  return <InstructorDashboard userName={userName || "Giảng viên"} />;
}

export default function InstructorDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center">
          <div className="size-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
