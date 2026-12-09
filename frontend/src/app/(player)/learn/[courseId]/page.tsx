import { Suspense } from "react";
import { getCachedCourseDetail } from "@/lib/cached_course_detail";
import { CoursePlayerClient } from "./CoursePlayerClient";

async function CoursePlayerWrapper({
  paramsPromise,
}: {
  paramsPromise: Promise<{ courseId: string }>;
}) {
  const { courseId } = await paramsPromise;
  const { detail } = await getCachedCourseDetail(courseId);
  return <CoursePlayerClient initialCourse={detail?.course ?? null} />;
}

export default function CoursePlayerPage({ params }: { params: Promise<{ courseId: string }> }) {
  return (
    <Suspense
      fallback={
        <div
          data-page="learn"
          className="min-h-screen bg-surface-container-low flex items-center justify-center text-muted-foreground"
        >
          <div className="flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span aria-live="polite">Đang mở Trình phát bài học…</span>
          </div>
        </div>
      }
    >
      <CoursePlayerWrapper paramsPromise={params} />
    </Suspense>
  );
}
