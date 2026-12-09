import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { PartnerService, type Partner } from "@/gen/partner/v1/partner_pb";
import { PartnersCatalogClient } from "./PartnersCatalogClient";

export const metadata: Metadata = {
  title: "Đối tác Giáo dục & Đào tạo",
  description:
    "Khám phá danh sách các trường đại học, viện nghiên cứu và tập đoàn đối tác chiến lược cấp chứng chỉ số hóa chuẩn OpenBadges trên LMS AI Study Assistant.",
};

async function getCachedPartners(): Promise<{
  partners: Partner[];
  fetchedAt: number;
  serverFetchFailed: boolean;
}> {
  "use cache";
  cacheTag("partners");

  try {
    const client = getPublicRpcServerClient(PartnerService);
    const res = await client.listPartners({});
    cacheLife("hours");
    return {
      partners: res.partners || [],
      fetchedAt: Date.now(),
      serverFetchFailed: false,
    };
  } catch {
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    return {
      partners: [],
      fetchedAt: Date.now(),
      serverFetchFailed: true,
    };
  }
}

async function PartnersCatalogWrapper() {
  const { partners, fetchedAt, serverFetchFailed } = await getCachedPartners();
  return (
    <PartnersCatalogClient
      initialPartners={serverFetchFailed ? undefined : partners}
      initialFetchedAt={serverFetchFailed ? undefined : fetchedAt}
    />
  );
}

export default function PartnersPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] bg-background flex items-center justify-center text-muted-foreground animate-pulse">
          Đang tải danh sách đối tác…
        </div>
      }
    >
      <PartnersCatalogWrapper />
    </Suspense>
  );
}
