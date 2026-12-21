import * as React from "react";
import { Progress as BaseProgress } from "@base-ui/react/progress";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

// --- LINEAR PROGRESS ---

export const linearTrackVariants = cva(
  "relative w-full shrink-0 overflow-hidden rounded-full bg-muted",
  {
    variants: {
      thickness: {
        sm: "h-1",
        default: "h-1.5",
        thick: "h-2",
      },
    },
    defaultVariants: {
      thickness: "default",
    },
  },
);

export interface LinearProgressProps extends Omit<
  React.ComponentProps<typeof BaseProgress.Root>,
  "value"
> {
  value?: number | null;
  showLabel?: boolean;
  label?: string;
  thickness?: "sm" | "default" | "thick";
  speed?: "default" | "slow";
}

export function LinearProgress({
  value,
  thickness = "default",
  showLabel = false,
  label = "Tiến độ",
  speed = "default",
  className,
  ref,
  ...props
}: LinearProgressProps) {
  const isIndeterminate = value === undefined || value === null;
  const normalizedValue = isIndeterminate ? 0 : Math.min(100, Math.max(0, value));

  return (
    <BaseProgress.Root
      ref={ref}
      value={isIndeterminate ? null : normalizedValue}
      aria-label={label}
      className={cn("w-full min-w-10 space-y-1.5", className)}
      {...props}
    >
      {showLabel && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-muted-foreground">{label}</span>
          <span className="font-semibold text-foreground tabular-nums">
            {isIndeterminate ? "Đang xử lý…" : `${Math.round(normalizedValue)}%`}
          </span>
        </div>
      )}
      <BaseProgress.Track className={linearTrackVariants({ thickness })}>
        {isIndeterminate ? (
          <div className="h-full w-full origin-left rounded-full bg-primary animate-progress-indeterminate motion-reduce:animate-none" />
        ) : (
          <BaseProgress.Indicator
            className={cn(
              "h-full rounded-full bg-primary transition-[width] ease-[var(--ease-out-expo)] motion-reduce:transition-none",
              speed === "slow" ? "duration-1000" : "duration-300",
            )}
            style={{ width: `${normalizedValue}%` }}
          />
        )}
      </BaseProgress.Track>
    </BaseProgress.Root>
  );
}

// --- CIRCULAR PROGRESS ---

// M3 Specs (com.google.android.material.progressindicator.CircularProgressIndicator):
// Standard indicatorSize: 40dp, trackThickness: 4dp
// Thick Expressive indicatorSize: 52dp, trackThickness: 8dp
export const circularSizeVariants = cva(
  "relative inline-flex items-center justify-center shrink-0 min-w-6 max-w-60",
  {
    variants: {
      size: {
        sm: "size-6", // 24dp M3 Small (Min size 24dp)
        md: "size-10", // 40dp M3 Medium Standard (Widget.Material3.CircularProgressIndicator)
        lg: "size-12", // 48dp M3 Large
        xl: "w-13 h-13", // 52dp M3 Expressive Thick (Widget.Material3Expressive.CircularProgressIndicator)
        huge: "size-60", // 240dp M3 Max Size Desktop
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

const strokeWidthMap = {
  sm: 3,
  md: 4,
  lg: 5,
  xl: 8, // 8dp trackThickness for 52dp Expressive variant
  huge: 8,
};

export interface CircularProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number | null;
  size?: "sm" | "md" | "lg" | "xl" | "huge";
  thick?: boolean;
  ariaLabel?: string;
}

export function CircularProgress({
  value,
  size = "md",
  thick = false,
  ariaLabel = "Đang tải",
  className,
  ...props
}: CircularProgressProps) {
  const isIndeterminate = value === undefined || value === null;
  const normalizedValue = isIndeterminate ? 75 : Math.min(100, Math.max(0, value));

  const effectiveSize = thick ? "xl" : size;
  const strokeWidth = strokeWidthMap[effectiveSize || "md"];
  const radius = 20 - strokeWidth / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (normalizedValue / 100) * circumference;

  return (
    <div
      aria-label={ariaLabel}
      aria-valuenow={isIndeterminate ? undefined : normalizedValue}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(circularSizeVariants({ size: effectiveSize, className }))}
      {...props}
    >
      {/* Clockwise rotation from top (-rotate-90), no mirroring needed for Circular in RTL */}
      <svg
        className={cn(
          "size-full transform -rotate-90 overflow-visible",
          isIndeterminate && "animate-spin",
        )}
        viewBox="0 0 40 40"
      >
        {/* Anatomy 2: Track circle (Secondary Container Color Role: stroke-secondary-container) */}
        <circle
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          className="stroke-secondary-container"
          strokeWidth={strokeWidth}
        />

        {/* Anatomy 1: Active indicator (Primary Color Role: stroke-primary) */}
        {isIndeterminate ? (
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            className="transition-[stroke-dashoffset,stroke-dasharray,opacity] duration-[400ms] ease-m3-emphasized stroke-primary"
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference * 0.75} ${circumference * 0.25}`}
            strokeLinecap="round"
          />
        ) : (
          <circle
            cx="20"
            cy="20"
            r={radius}
            fill="none"
            className="transition-[stroke-dashoffset,stroke-dasharray,opacity] duration-[400ms] ease-m3-emphasized stroke-primary"
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}

// Single clean compound component export: Progress
export const Progress = Object.assign(LinearProgress, {
  Linear: LinearProgress,
  Circular: CircularProgress,
});
