import * as React from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

export const errorStateVariants = cva(
  "w-full flex flex-col items-center justify-center text-center rounded-2xl border border-destructive/25 bg-destructive/5",
  {
    variants: {
      size: {
        sm: "px-4 py-6 gap-2.5",
        md: "px-6 py-10 gap-3",
        lg: "px-8 py-14 gap-4",
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

export interface ErrorStateProps
  extends React.ComponentProps<"section">, VariantProps<typeof errorStateVariants> {
  title?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  action?: React.ReactNode;
}

export function ErrorState({
  title = "Không thể tải dữ liệu",
  description = "Đã xảy ra sự cố kết nối. Vui lòng thử lại sau giây lát.",
  onRetry,
  retryLabel = "Thử lại",
  action,
  size,
  className,
  ref,
  ...props
}: ErrorStateProps) {
  return (
    <section
      ref={ref}
      role="alert"
      className={cn(errorStateVariants({ size, className }))}
      {...props}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/15 text-destructive">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-card-title text-on-surface">{title}</h3>
        {description && <p className="text-body text-on-surface-variant">{description}</p>}
      </div>
      {(onRetry || action) && (
        <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button
              type="button"
              variant="outlined"
              size="sm"
              onClick={onRetry}
              leadingIcon={<RefreshCw className="w-4 h-4" aria-hidden="true" />}
            >
              {retryLabel}
            </Button>
          )}
          {action}
        </div>
      )}
    </section>
  );
}
