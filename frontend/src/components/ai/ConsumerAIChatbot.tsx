"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";

const AIChatbot = dynamic(() => import("@/components/ai/AIChatbot").then((mod) => mod.AIChatbot), {
  ssr: false,
});

const HIDDEN_ROUTE_PREFIXES = ["/learn", "/auth"] as const;

function shouldHideFloatingChatbot(pathname: string | null): boolean {
  if (!pathname) return false;
  return HIDDEN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Mounted once at the root layout so the unified floating/dockable AI Assistant
 * keeps its conversation state seamlessly while navigating across all platform
 * workspaces (Consumer, Studio, Org, and Admin).
 *
 * Unmounts only on `/learn` (which renders the embedded split-pane LearnPageAIChatbot
 * on the same `default` agent) and `/auth`, and never mounts for unauthenticated guests.
 */
export function ConsumerAIChatbot() {
  const { isAuthenticated } = useAuth();
  const pathname = usePathname();

  if (!isAuthenticated || shouldHideFloatingChatbot(pathname)) {
    return null;
  }

  return <AIChatbot />;
}
