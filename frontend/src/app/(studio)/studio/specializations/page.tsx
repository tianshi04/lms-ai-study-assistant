"use client";

import { Layers } from "lucide-react";
import { SpecializationsTab } from "@/app/(studio)/studio/courses/components/SpecializationsTab";
import { useAuth } from "@/components/providers/AuthProvider";

export default function StudioSpecializationsPage() {
  const { isInstructorOrAdmin } = useAuth();

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-primary text-xs font-bold uppercase tracking-wider">
          <Layers className="w-4 h-4" aria-hidden="true" />
          <span>Lộ trình Chuyên ngành (Combo -25%)</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
          Quản lý Chuyên ngành
        </h1>
        <p className="text-sm text-muted-foreground">
          Gộp các khóa học đơn lẻ thành lộ trình chuyên sâu và cấp chứng chỉ chuyên ngành cho học
          viên.
        </p>
      </div>

      <SpecializationsTab isInstructorOrAdmin={isInstructorOrAdmin} />
    </main>
  );
}
