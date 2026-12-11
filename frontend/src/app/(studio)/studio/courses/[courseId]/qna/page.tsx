import { Suspense } from "react";
import { Progress } from "@/components/ui/Progress";
import { ForumWorkspace } from "@/components/forum/ForumWorkspace";

async function CourseQnaContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  return <ForumWorkspace mode="studio" fixedCourseId={courseId} />;
}

export default function CourseStudioQnaPage({ params }: { params: Promise<{ courseId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center gap-3 text-muted-foreground">
          <Progress.Circular size="md" />
          <span className="text-sm font-medium">Đang tải thảo luận khóa học…</span>
        </div>
      }
    >
      <CourseQnaContent params={params} />
    </Suspense>
  );
}
