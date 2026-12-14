"use client";

import { Layers } from "lucide-react";
import { SpecializationsTab } from "@/app/(studio)/studio/courses/components/SpecializationsTab";
import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";

export default function StudioSpecializationsPage() {
  const { isInstructorOrAdmin } = useAuth();

  return (
    <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-20 space-y-5">
      {/* Compact Studio Header */}
      <div className="bg-card rounded-2xl px-5 py-4 border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Layers className="size-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground tracking-tight">
              Quản lý Chuyên ngành
            </h1>
            <Badge variant="primary" size="sm">
              Gói ưu đãi -25%
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Gộp các khóa học đơn lẻ thành lộ trình chuyên sâu và cấp chứng chỉ chuyên ngành cho học
            viên.
          </p>
        </div>
      </div>

      <SpecializationsTab isInstructorOrAdmin={isInstructorOrAdmin} />
    </main>
  );
}
