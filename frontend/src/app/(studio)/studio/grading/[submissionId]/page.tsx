"use client";

import { Suspense, useEffect } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { EvaluationWorkspace } from "@/components/studio/EvaluationModal";
import { Progress } from "@/components/ui/Progress";

function GradingSubmissionDetailContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated } = useAuth();

  const rawSubmissionId = params?.submissionId;
  const candidateId = typeof rawSubmissionId === "string" ? rawSubmissionId.trim() : "";
  const submissionId =
    candidateId && candidateId !== "undefined" && candidateId !== "null" ? candidateId : "";
  const modeParam = searchParams.get("mode");
  const initialMode: "view" | "grade" = modeParam === "view" ? "view" : "grade";
  const fromParam = searchParams.get("from");
  const returnHref = fromParam && fromParam.startsWith("/studio") ? fromParam : "/studio/grading";

  useEffect(() => {
    if (!isAuthenticated) {
      const qs = searchParams.toString();
      const currentPath = `/studio/grading/${encodeURIComponent(submissionId)}${qs ? `?${qs}` : ""}`;
      router.replace(`/auth/login?redirect=${encodeURIComponent(currentPath)}`);
    }
  }, [isAuthenticated, router, submissionId, searchParams]);

  if (!isAuthenticated) {
    return (
      <div className="min-h-[60vh] bg-background flex items-center justify-center">
        <Progress.Circular size="md" ariaLabel="Đang kiểm tra quyền truy cập" />
      </div>
    );
  }

  return (
    <EvaluationWorkspace
      submissionId={submissionId}
      initialMode={initialMode}
      onClose={() => router.push(returnHref)}
    />
  );
}

export default function StudioGradingSubmissionPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] bg-background flex items-center justify-center gap-3 text-muted-foreground">
          <Progress.Circular size="md" ariaLabel="Đang tải bài nộp chấm điểm" />
          <span className="text-sm font-medium">Đang tải bài nộp chấm điểm…</span>
        </div>
      }
    >
      <GradingSubmissionDetailContent />
    </Suspense>
  );
}
