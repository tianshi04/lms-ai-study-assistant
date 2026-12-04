import { Suspense } from "react";
import { CourseStudioNavBar } from "@/components/layout/CourseStudioNavBar";

export default function CourseStudioLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ courseId: string }>;
}) {
  return (
    <div className="flex-1 flex flex-col min-w-0">
      <Suspense
        fallback={
          <div className="h-[104px] bg-surface-container-low border-b border-outline-variant" />
        }
      >
        <CourseStudioNavBar params={params} />
      </Suspense>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
