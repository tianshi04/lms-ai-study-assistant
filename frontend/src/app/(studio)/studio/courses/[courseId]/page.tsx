import { Suspense } from "react";
import { redirect } from "next/navigation";

async function RedirectToCurriculum({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  redirect(`/studio/courses/${courseId}/curriculum`);
  return null;
}

export default function CourseStudioIndexPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <RedirectToCurriculum params={params} />
    </Suspense>
  );
}
