"use client";

import { BookOpen } from "lucide-react";
import { AdminCourseQualityTable } from "@/components/dashboard/admin/AdminCourseQualityTable";

export default function AdminCoursesQualityPage() {
  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <BookOpen className="w-6 h-6 text-primary" aria-hidden="true" />
          <span>Quản lý Chất lượng Khóa học</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Giám sát tỷ lệ hoàn thành, điểm đánh giá, tiến độ bài giảng và chất lượng học liệu toàn
          sàn.
        </p>
      </div>

      <AdminCourseQualityTable />
    </main>
  );
}
