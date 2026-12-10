import * as React from "react";
import { cn } from "@/lib/utils";

export interface SkeletonProps extends React.ComponentProps<"div"> {
  /** Delays visual appearance by 150ms to prevent flash on sub-150ms cached/instant loads. Defaults to true. */
  delay?: boolean;
}

export function Skeleton({ className, delay = true, ref, ...props }: SkeletonProps) {
  return (
    <div
      ref={ref}
      className={cn("skeleton-shimmer rounded-md bg-muted", delay && "skeleton-delayed", className)}
      {...props}
    />
  );
}
