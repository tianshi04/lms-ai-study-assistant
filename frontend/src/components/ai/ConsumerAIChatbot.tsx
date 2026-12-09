"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";

const AIChatbot = dynamic(() => import("@/components/ai/AIChatbot").then((mod) => mod.AIChatbot), {
  ssr: false,
});

const HIDDEN_ROUTE_PREFIXES = ["/learn", "/auth", "/studio", "/org", "/admin"] as const;

function shouldHideConsumerChatbot(pathname: string | null): boolean {
  if (!pathname) return false;
  return HIDDEN_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Mounted once at the root layout so the floating AI Assistant keeps its conversation
 * state seamlessly while navigating across discovery, learner, and account pages
 * (`/`, `/courses`, `/my-learning`, `/billing`, `/forum`, `/settings`, `/notifications`, `/verify`, `/partners`).
 *
 * Unmounts on operational/player routes (`/learn`, `/auth`, `/studio`, `/org`, `/admin`)
 * and never mounts for unauthenticated guests.
 */
export function ConsumerAIChatbot() {
  const { isAuthenticated } = useAuth();
  const pathname = usePathname();

  if (!isAuthenticated || shouldHideConsumerChatbot(pathname)) {
    return null;
  }

  return <AIChatbot />;
}
