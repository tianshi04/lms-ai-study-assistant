"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { LearningDashboard } from "@/components/home/LearningDashboard";
import { Progress } from "@/components/ui/Progress";

export default function LearnerDashboardPage() {
  const router = useRouter();
  const { userName, isAuthenticated } = useAuth();

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace("/auth/login?redirect=/learner/dashboard");
    }
  }, [isAuthenticated, router]);

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Progress.Circular size="md" ariaLabel="Đang kiểm tra quyền truy cập" />
      </div>
    );
  }

  return <LearningDashboard userName={userName || "Học viên"} />;
}
