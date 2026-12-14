import { Suspense } from "react";
import type { Metadata } from "next";
import { Progress } from "@/components/ui/Progress";
import { StudioGradingCockpit } from "@/components/studio/StudioGradingCockpit";

export const metadata: Metadata = {
  title: "Chấm bài & Phúc khảo | LMS Studio",
  description:
    "Bàn làm việc sư phạm dành cho Giảng viên & Trợ giảng: Xử lý bài tập, khiếu nại và công bố điểm tức thì.",
};

interface GradingPageProps {
  params: Promise<{ courseId: string }>;
}

async function GradingContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await params;
  return <StudioGradingCockpit courseId={courseId} />;
}

export default function GradingPage({ params }: GradingPageProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] bg-background flex items-center justify-center gap-3 text-muted-foreground">
          <Progress.Circular size="md" ariaLabel="Đang tải bàn làm việc chấm bài" />
          <span className="text-sm font-medium">Đang tải bàn làm việc chấm bài…</span>
        </div>
      }
    >
      <GradingContent params={params} />
    </Suspense>
  );
}
