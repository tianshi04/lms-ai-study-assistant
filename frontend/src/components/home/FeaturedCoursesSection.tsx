import Link from "next/link";
import { cacheLife, cacheTag } from "next/cache";
import { ArrowRight } from "lucide-react";
import { CatalogService, type Course } from "@/gen/catalog/v1/catalog_pb";
import { getPublicRpcServerClient } from "@/lib/server_connect_client";
import { CourseCard } from "@/components/course/CourseCard";

async function getFeaturedCourses(): Promise<Course[]> {
  "use cache";
  cacheTag("courses", "catalog", "landing-featured");

  try {
    const client = getPublicRpcServerClient(CatalogService);
    const response = await client.listCourses({ pageSize: 3 });
    cacheLife("hours");
    return response.courses;
  } catch {
    cacheLife({ stale: 5, revalidate: 5, expire: 10 });
    return [];
  }
}

export async function FeaturedCoursesSection() {
  const courses = await getFeaturedCourses();

  if (courses.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="featured-courses-heading" className="border-t border-outline-variant">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 max-w-[60ch]">
            <h2
              id="featured-courses-heading"
              className="text-2xl sm:text-3xl font-bold tracking-tight text-on-surface"
            >
              Khóa học đang mở ghi danh
            </h2>
            <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed">
              Xem trước đề cương từng tuần, giảng viên phụ trách và lựa chọn hình thức học phù hợp
              trước khi bắt đầu.
            </p>
          </div>
          <Link
            href="/courses"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-4 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-sm"
          >
            <span>Xem tất cả khóa học</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} eagerPrefetch />
          ))}
        </div>
      </div>
    </section>
  );
}
