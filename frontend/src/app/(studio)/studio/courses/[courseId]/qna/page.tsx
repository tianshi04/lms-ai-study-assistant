"use client";

import { use, Suspense } from "react";
import Link from "next/link";
import { MessageSquare, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Progress } from "@/components/ui/Progress";
import { ForumTab } from "@/components/player/ForumTab";
import { useCourseDetailQuery } from "@/lib/query_hooks";

function CourseQnaContent({ params }: { params: Promise<{ courseId: string }> }) {
  const { courseId } = use(params);
  const { data: courseRes, isLoading } = useCourseDetailQuery(courseId, {
    enabled: Boolean(courseId),
  });
  const course = courseRes?.course;

  if (isLoading) {
    return (
      <div className="py-20 flex items-center justify-center gap-3 text-muted-foreground">
        <Progress.Circular size="sm" />
        <span className="text-sm">Đang tải thảo luận khóa học…</span>
      </div>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-extrabold text-foreground flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-primary" aria-hidden="true" />
            <span>Hỏi đáp &amp; Điều phối Thảo luận</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Trả lời câu hỏi của học viên và ghim câu trả lời chuẩn trong khóa{" "}
            <strong className="text-foreground">{course?.title || courseId}</strong>.
          </p>
        </div>
        <Button
          variant="outlined"
          size="sm"
          render={<Link href={`/forum?courseId=${courseId}`} />}
          className="gap-1.5 shrink-0"
        >
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
          <span>Mở diễn đàn toàn màn hình</span>
        </Button>
      </div>

      <ForumTab courseId={courseId} itemId="" />
    </main>
  );
}

export default function CourseStudioQnaPage({ params }: { params: Promise<{ courseId: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="py-20 flex items-center justify-center">
          <Progress.Circular size="md" />
        </div>
      }
    >
      <CourseQnaContent params={params} />
    </Suspense>
  );
}
