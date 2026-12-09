import { cacheLife, cacheTag } from "next/cache";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { CatalogService, type GetCourseDetailResponse } from "@/gen/catalog/v1/catalog_pb";

/**
 * Shared `"use cache"` server fetch for public Course Detail data.
 * Reused across `/courses/[courseId]` (metadata + page hydration) and `/learn/[courseId]`
 * (player syllabus hydration). Scoped strictly to per-course tags (both requested idOrSlug
 * and resolved UUID) so single-course edits/reviews do not flush the entire catalog.
 */
export async function getCachedCourseDetail(courseId: string): Promise<{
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
