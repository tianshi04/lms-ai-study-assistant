"use client";

import dynamic from "next/dynamic";
import { useAuth } from "@/components/providers/AuthProvider";

const AIChatbot = dynamic(() => import("@/components/ai/AIChatbot").then((mod) => mod.AIChatbot), {
  ssr: false,
});

export function ConsumerAIChatbot() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return null;
  return <AIChatbot />;
}
