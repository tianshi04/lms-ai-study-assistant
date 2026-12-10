import * as React from "react";
import { Progress as BaseProgress } from "@base-ui/react/progress";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

// --- LINEAR PROGRESS ---

// M3 Measurement Specs (matching Google M3 Specs):
// Active Indicator & Stop Dot: Primary (sys.color.primary / bg-primary)
// Track: Secondary Container (sys.color.secondary-container / bg-secondary-container)
// Track Thickness Options:
// 1. Fixed (4dp): Standard default track thickness (thickness="default")
// 2. Configurable / Thick (8dp): M3 Expressive track thickness (thickness="thick" / thick={true})
export const linearTrackVariants = cva(
  "w-full relative block shrink-0 flex items-center transition-[height] duration-[400ms]",
  {
    variants: {
      thickness: {
        default: "h-1", // 4dp M3 Standard Fixed (Row 1)
        thick: "h-2", // 8dp M3 Expressive Thick (Row 2)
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
  progress?: number;
  showLabel?: boolean;
  label?: string;
  thick?: boolean;
  thickness?: "default" | "thick";
  inset?: boolean; // 4dp Screen Inset Rule
  showStopIndicator?: boolean;
  speed?: "default" | "slow";
}

export function LinearProgress({
  value,
  progress,
  thickness,
  showLabel = false,
  label = "Tiến độ",
  thick = false,
  inset = false,
  showStopIndicator = true,
  speed = "default",
  className,
  ref,
  ...props
}: LinearProgressProps) {
  const rawValue = value ?? progress;
  const isIndeterminate = rawValue === undefined || rawValue === null;
  const normalizedValue = isIndeterminate ? 0 : Math.min(100, Math.max(0, rawValue));

  // Determine exact M3 track thickness variant (Default: 4dp, Thick: 8dp)
  const isThick = thick || thickness === "thick";
  const variantKey = isThick ? "thick" : "default";
  const inactiveHeightClass = isThick ? "h-2" : "h-1";

  return (
    <BaseProgress.Root
      ref={ref}
      value={isIndeterminate ? null : normalizedValue}
      aria-label={label}
      className={cn("w-full min-w-10 space-y-1.5", inset && "px-1", className)}
      {...props}
    >
      {showLabel && (
        <div className="flex justify-between items-center text-xs font-medium text-on-surface-variant">
          <span>{label}</span>
          <span className="tabular-nums">
            {isIndeterminate ? "Đang xử lý…" : `${Math.round(normalizedValue)}%`}
          </span>
        </div>
      )}
      <BaseProgress.Track className={cn(linearTrackVariants({ thickness: variantKey }))}>
        {isIndeterminate ? (
          /* Anatomy 1: Active indicator */
          <div className="size-full bg-secondary-container rounded-full overflow-hidden relative">
            <div className="h-full w-1/2 rounded-full animate-linear-indeterminate rtl:animate-linear-indeterminate-rtl flex items-center overflow-visible bg-primary" />
          </div>
        ) : (
          <div className="size-full flex items-center gap-1 rtl:flex-row-reverse relative">
            {/* Anatomy 1: Active indicator (Primary Color Roles: bg-primary) */}
            <BaseProgress.Indicator
              className={cn(
                "h-full transition-[width,opacity] relative flex items-center shrink-0 rounded-full bg-primary",
                speed === "slow"
                  ? "duration-[1200ms] ease-out"
                  : "duration-[400ms] ease-m3-emphasized",
                normalizedValue > 0 ? "min-w-2 opacity-100" : "min-w-0 opacity-0",
              )}
              style={{ width: `${normalizedValue}%` }}
            />

            {/* Anatomy 2: Inactive Track (Secondary Container Color Role: bg-secondary-container) */}
            <div
              className={cn(
                "flex-1 rounded-full bg-secondary-container relative transition-[flex,opacity]",
                speed === "slow" ? "duration-[1200ms] ease-out" : "duration-[400ms]",
                inactiveHeightClass,
                normalizedValue >= 100 && "hidden",
              )}
            />

            {/* Anatomy 3: Stop indicator dot (4dp circle dot, exact 2dp right offset, centered vertically) */}
            {showStopIndicator && normalizedValue < 100 && (
              <span
                className="absolute right-0.5 rtl:right-auto rtl:left-0.5 top-1/2 -translate-y-1/2 rounded-full w-1 h-1 shrink-0 z-10 bg-primary"
                aria-hidden="true"
              />
            )}
          </div>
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
