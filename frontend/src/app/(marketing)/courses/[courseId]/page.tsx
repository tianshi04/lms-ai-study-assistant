import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { CatalogService, type GetCourseDetailResponse } from "@/gen/catalog/v1/catalog_pb";
import { CourseDetailClient } from "./CourseDetailClient";

/**
 * Shared cached server fetch for Course Detail metadata & initial page hydration.
 * Scoped strictly to per-course tags (both requested idOrSlug and resolved UUID)
 * so single-course edits/reviews do not invalidate the entire 151-course catalog.
 */
async function getCachedCourseDetail(courseId: string): Promise<{
  detail: GetCourseDetailResponse | null;
  fetchedAt: number;
}> {
  "use cache";
  cacheTag(`course-${courseId}`);

  try {
    const client = getPublicRpcServerClient(CatalogService);
    const res = await client.getCourseDetail({ idOrSlug: courseId });
    if (!res.course) {
      cacheLife({ stale: 5, revalidate: 5, expire: 10 });
      return { detail: null, fetchedAt: Date.now() };
    }
    if (res.course.id && res.course.id !== courseId) {
      cacheTag(`course-${res.course.id}`);
    }
    cacheLife("hours");
    return { detail: res, fetchedAt: Date.now() };
  } catch {
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    return { detail: null, fetchedAt: Date.now() };
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<Metadata> {
  const { courseId } = await params;
  const { detail } = await getCachedCourseDetail(courseId);
  if (!detail?.course) {
    return {
      title: "Chi tiết Khóa học",
      description: "Khóa học chất lượng cao trên LMS AI Study Assistant",
    };
  }
  return {
    title: detail.course.title,
    description: detail.course.description
      ? detail.course.description.slice(0, 160)
      : "Khóa học chất lượng cao trên LMS AI Study Assistant",
  };
}

async function CourseDetailWrapper({
  paramsPromise,
}: {
  paramsPromise: Promise<{ courseId: string }>;
}) {
  const { courseId } = await paramsPromise;
  const { detail, fetchedAt } = await getCachedCourseDetail(courseId);
  return (
    <CourseDetailClient
      courseId={courseId}
      initialCourseDetail={detail}
      initialFetchedAt={fetchedAt}
    />
  );
}

export default function CourseDetailPage({ params }: { params: Promise<{ courseId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex items-center justify-center text-muted-foreground animate-pulse">
          Đang tải thông tin khóa học…
        </div>
      }
    >
      <CourseDetailWrapper paramsPromise={params} />
    </Suspense>
  );
}
