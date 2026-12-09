import { Suspense } from "react";
import type { Metadata } from "next";
import { SpecializationDetailClient } from "./SpecializationDetailClient";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Chương trình Chuyên ngành | ${id}`,
    description:
      "Khám phá lộ trình học tập chuyên ngành, mua trọn bộ ưu đãi và nhận Chứng chỉ Chuyên ngành xác thực.",
  };
}

async function SpecializationContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>;
}) {
  const { id } = await paramsPromise;
  return <SpecializationDetailClient specializationId={id} />;
}

export default function SpecializationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground animate-pulse">
          Đang tải thông tin chuyên ngành…
        </div>
      }
    >
      <SpecializationContent paramsPromise={params} />
    </Suspense>
  );
}
