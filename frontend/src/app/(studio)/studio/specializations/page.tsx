"use client";

import { SpecializationsTab } from "@/app/(studio)/studio/courses/components/SpecializationsTab";
import { useAuth } from "@/components/providers/AuthProvider";

export default function StudioSpecializationsPage() {
  const { isInstructorOrAdmin } = useAuth();

  return (
    <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20">
      <SpecializationsTab isInstructorOrAdmin={isInstructorOrAdmin} />
    </main>
  );
}
