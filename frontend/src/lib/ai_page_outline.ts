"use client";

import { useEffect, useRef } from "react";

type OutlineBuilder = () => string[];

let activeBuilder: OutlineBuilder | null = null;

/** Reads the structured outline (with real entity ids) published by the current page. */
export function readPageOutline(): string[] {
  return activeBuilder?.() ?? [];
}

/**
 * Publishes the page's entities with their real ids so the assistant can target them in
 * page actions. The visible DOM only has titles. Read through `/live/screen.md`.
 */
export function usePageOutline(build: OutlineBuilder): void {
  const buildRef = useRef(build);
  buildRef.current = build;

  useEffect(() => {
    const builder: OutlineBuilder = () => buildRef.current();
    activeBuilder = builder;
    return () => {
      if (activeBuilder === builder) activeBuilder = null;
    };
  }, []);
}
