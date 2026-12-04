"use client";

import { Award } from "lucide-react";
import { AdminCertificatesPanel } from "@/components/dashboard/admin/AdminCertificatesPanel";

export default function AdminCertificatesPage() {
  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <Award className="w-6 h-6 text-primary" aria-hidden="true" />
          <span>Quản lý Chứng chỉ &amp; Thu hồi</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Tra cứu toàn bộ chứng chỉ xác minh đã phát hành trên hệ thống và xử lý thu hồi khi có vi
          phạm học thuật.
        </p>
      </div>

      <AdminCertificatesPanel />
    </main>
  );
}
