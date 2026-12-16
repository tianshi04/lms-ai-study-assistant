import * as React from "react";
import { cn } from "@/lib/utils";

const SHAPE_CLASSES = {
  md: "rounded-md",
  lg: "rounded-lg",
  xl: "rounded-xl",
  full: "rounded-full",
} as const;

export interface SkeletonProps extends React.ComponentProps<"div"> {
  /** Delays visual appearance by 150ms to prevent flash on sub-150ms cached/instant loads. Defaults to true. */
  delay?: boolean;
  /** Border radius token for the skeleton placeholder. Defaults to "md". */
  shape?: keyof typeof SHAPE_CLASSES;
}

export function Skeleton({ className, delay = true, shape = "md", ref, ...props }: SkeletonProps) {
  return (
    <div
      ref={ref}
      className={cn(
        "skeleton-shimmer bg-muted",
        SHAPE_CLASSES[shape],
        delay && "skeleton-delayed",
        className,
      )}
      {...props}
    />
  );
}
