"use client";

import dynamic from "next/dynamic";
import { useAuth } from "@/components/providers/AuthProvider";

const StudioAIChatbot = dynamic(
  () => import("@/components/studio/StudioAIChatbot").then((m) => m.StudioAIChatbot),
  { ssr: false },
);

export function StudioAIChatbotMount() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return null;
  return <StudioAIChatbot />;
}
