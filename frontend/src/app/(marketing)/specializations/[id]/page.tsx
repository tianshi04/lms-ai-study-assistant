import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { CatalogService, type Specialization } from "@/gen/catalog/v1/catalog_pb";
import { SpecializationDetailClient } from "./SpecializationDetailClient";

async function getCachedSpecializationDetail(idOrSlug: string): Promise<{
  specialization: Specialization | null;
  fetchedAt: number;
}> {
  "use cache";
  cacheTag("specializations", `specialization-${idOrSlug}`);

  try {
    const client = getPublicRpcServerClient(CatalogService);
    const res = await client.getSpecialization({ idOrSlug });
    if (!res.specialization) {
      cacheLife({ stale: 5, revalidate: 5, expire: 10 });
      return { specialization: null, fetchedAt: Date.now() };
    }
    if (res.specialization.id && res.specialization.id !== idOrSlug) {
      cacheTag(`specialization-${res.specialization.id}`);
    }
    cacheLife("hours");
    return { specialization: res.specialization, fetchedAt: Date.now() };
  } catch {
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    return { specialization: null, fetchedAt: Date.now() };
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const { specialization } = await getCachedSpecializationDetail(id);
  if (!specialization) {
    return {
      title: `Chương trình Chuyên ngành | ${id}`,
      description:
        "Khám phá lộ trình học tập chuyên ngành, mua trọn bộ ưu đãi và nhận Chứng chỉ Chuyên ngành xác thực.",
    };
  }
  return {
    title: specialization.title,
    description: specialization.description
      ? specialization.description.slice(0, 160)
      : "Khám phá lộ trình học tập chuyên ngành, mua trọn bộ ưu đãi và nhận Chứng chỉ Chuyên ngành xác thực.",
  };
}

async function SpecializationContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ id: string }>;
}) {
  const { id } = await paramsPromise;
  const { specialization, fetchedAt } = await getCachedSpecializationDetail(id);
  return (
    <SpecializationDetailClient
      specializationId={id}
      initialSpecialization={specialization}
      initialFetchedAt={fetchedAt}
    />
  );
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
