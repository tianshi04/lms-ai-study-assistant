"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

function clearStaleInteractiveFocus() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && (active.tagName === "A" || active.tagName === "BUTTON")) {
    active.blur();
  }
}

/**
 * Clears stale focus on links/buttons after route transitions, browser back/forward
 * (popstate), or bfcache restores (pageshow), preventing stuck focus rings or
 * hover-like highlights on previously clicked cards.
 */
export function NavigationFocusReset() {
  const pathname = usePathname();

  useEffect(() => {
    clearStaleInteractiveFocus();
  }, [pathname]);

  useEffect(() => {
    const handlePopState = () => {
      clearStaleInteractiveFocus();
      requestAnimationFrame(clearStaleInteractiveFocus);
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        clearStaleInteractiveFocus();
        requestAnimationFrame(clearStaleInteractiveFocus);
      }
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  return null;
}
