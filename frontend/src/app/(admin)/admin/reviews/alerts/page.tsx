"use client";

import { AlertTriangle } from "lucide-react";
import { AdminQualityAlerts } from "@/components/dashboard/admin/AdminQualityAlerts";
import { useAdminAssessmentAlertsQuery } from "@/lib/queries/useAssessmentQueries";
import { useAdminCatalogStatsQuery } from "@/lib/queries/useCatalogQueries";
import { useAdminCertificateStatsQuery } from "@/lib/queries/useCertificateQueries";

export default function AdminQualityAlertsPage() {
  const assessmentQuery = useAdminAssessmentAlertsQuery();
  const catalogQuery = useAdminCatalogStatsQuery();
  const certificateQuery = useAdminCertificateStatsQuery();

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold text-foreground flex items-center gap-2">
          <AlertTriangle className="w-6 h-6 text-warning-text" aria-hidden="true" />
          <span>Cảnh báo Chất lượng &amp; Đánh giá thấp</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          Giám sát bài kiểm tra có tỷ lệ trượt bất thường và các đánh giá 1–2 sao cần phản hồi.
        </p>
      </div>

      <AdminQualityAlerts
        assessmentAlerts={assessmentQuery.data?.alerts ?? []}
        assessmentTotal={assessmentQuery.data?.totalCount}
        lowReviews={catalogQuery.data?.lowReviews ?? []}
        lowReviewTotal={catalogQuery.data?.lowReviewTotal}
        certificateTotal={certificateQuery.data?.certificatesIssued}
        isAssessmentLoading={assessmentQuery.isLoading}
        isReviewsLoading={catalogQuery.isLoading}
      />
    </main>
  );
}
