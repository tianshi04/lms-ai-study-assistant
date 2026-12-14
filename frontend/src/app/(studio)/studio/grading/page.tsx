"use client";

import { Suspense } from "react";
import { Progress } from "@/components/ui/Progress";
import { StudioGradingCockpit } from "@/components/studio/StudioGradingCockpit";

export default function StudioGradingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] bg-background flex items-center justify-center gap-3 text-muted-foreground">
          <Progress.Circular size="md" ariaLabel="Đang tải trung tâm chấm bài" />
          <span className="text-sm font-medium">Đang tải trung tâm chấm bài…</span>
        </div>
      }
    >
      <StudioGradingCockpit />
    </Suspense>
  );
}
