"use client";

import * as React from "react";
import { Arc, Blocks, BouncingDots } from "loading-dev";
import { cn } from "@/lib/utils";

const SPINNER_SIZE_MAP = {
  xs: 14,
  sm: 16,
  md: 20,
  lg: 28,
} as const;

export type SpinnerSize = keyof typeof SPINNER_SIZE_MAP | number;
export type SpinnerVariant = "arc" | "blocks" | "dots";

export interface SpinnerProps {
  /** Visual indicator style: `arc` for actions/uploads/buttons, `blocks` for compute/grading/lab runs, `dots` for AI thinking wave. */
  variant?: SpinnerVariant;
  /** Semantic size preset or explicit pixel size. */
  size?: SpinnerSize;
  /** Animation duration in milliseconds. */
  duration?: number;
  /** Pause or run animation explicitly (also respects global `prefers-reduced-motion`). */
  playState?: "running" | "paused";
  /** Accessible status label. When omitted, indicator is treated as decorative (`aria-hidden="true"`). */
  label?: string;
  className?: string;
}

export function Spinner({
  variant = "arc",
  size = "sm",
  duration,
  playState,
  label,
  className,
}: SpinnerProps) {
  const pixelSize = typeof size === "number" ? size : SPINNER_SIZE_MAP[size];
  const indicator =
    variant === "blocks" ? (
      <Blocks
        size={pixelSize}
        color="currentColor"
        duration={duration}
        playState={playState}
        className="shrink-0"
      />
    ) : variant === "dots" ? (
      <BouncingDots
        size={pixelSize}
        color="currentColor"
        duration={duration}
        playState={playState}
        className="shrink-0"
      />
    ) : (
      <Arc
        size={pixelSize}
        color="currentColor"
        duration={duration}
        playState={playState}
        className="shrink-0"
      />
    );

  if (label) {
    return (
      <output
        aria-label={label}
        className={cn("inline-flex items-center justify-center shrink-0", className)}
      >
        {indicator}
      </output>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex items-center justify-center shrink-0", className)}
    >
      {indicator}
    </span>
  );
}
