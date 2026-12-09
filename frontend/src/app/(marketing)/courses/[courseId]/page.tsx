import { Suspense } from "react";
import type { Metadata } from "next";
import { getCachedCourseDetail } from "@/lib/cached_course_detail";
import { CourseDetailClient } from "./CourseDetailClient";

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
