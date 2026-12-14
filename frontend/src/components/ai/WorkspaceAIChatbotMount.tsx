"use client";

import dynamic from "next/dynamic";
import { useAuth } from "@/components/providers/AuthProvider";
import type { OpsWorkspaceKind } from "@/components/ai/WorkspaceAIChatbot";

const WorkspaceAIChatbot = dynamic(
  () => import("@/components/ai/WorkspaceAIChatbot").then((m) => m.WorkspaceAIChatbot),
  { ssr: false },
);

export function WorkspaceAIChatbotMount({ workspace }: { workspace: OpsWorkspaceKind }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return null;
  return <WorkspaceAIChatbot workspace={workspace} />;
}
