"use client";

import { Suspense } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import { InstructorDashboard } from "@/components/dashboard/InstructorDashboard";
import { useInstructorCoursesQuery } from "@/lib/query_hooks";

function DashboardContent() {
  const { userName, isAuthenticated, isInstructorOrAdmin } = useAuth();
  const { data: courses = [], isLoading } = useInstructorCoursesQuery(5, {
    enabled: isAuthenticated,
    retry: false,
  });

  if (!isInstructorOrAdmin && !isLoading && courses.length === 0) {
    return null;
  }

  return <InstructorDashboard userName={userName || "Giảng viên"} />;
}

export default function InstructorDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
