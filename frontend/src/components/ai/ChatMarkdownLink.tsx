"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { sanitizeAiNavigationPath } from "@/lib/safe_redirect";
import { cn } from "@/lib/utils";

const LINK_CLASS =
  "font-medium text-primary underline underline-offset-2 hover:text-primary-hover wrap-anywhere";

/** Rewrites absolute links to this site as paths so they stay inside the running app. */
function toInternalPath(href: string): string {
  if (typeof window === "undefined" || !/^https?:\/\//i.test(href)) return href;
  try {
    const url = new URL(href);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : href;
  } catch {
    return href;
  }
}

/**
 * Link inside assistant messages. Internal paths use client-side navigation, so the page
 * never reloads and the conversation stays open. External links open in a new tab.
 */
export function ChatMarkdownLink({
  href = "",
  children,
  className,
}: ComponentProps<"a"> & { node?: unknown }) {
  const target = toInternalPath(href);

  if (target.startsWith("/")) {
    const safePath = sanitizeAiNavigationPath(target);
    if (!safePath) return <span>{children}</span>;
    return (
      <Link href={safePath} className={cn(LINK_CLASS, className)}>
        {children}
      </Link>
    );
  }

  if (!/^(https?:|mailto:)/i.test(target)) return <span>{children}</span>;
  return (
    <a
      href={target}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(LINK_CLASS, className)}
    >
      {children}
    </a>
  );
}
