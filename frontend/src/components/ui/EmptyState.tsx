import * as React from "react";
import { Inbox } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const emptyStateVariants = cva(
  "w-full flex flex-col items-center justify-center text-center",
  {
    variants: {
      variant: {
        standalone: "rounded-xl border border-dashed border-border bg-card/60",
        embedded: "rounded-none border-0 bg-transparent",
      },
      size: {
        sm: "px-4 py-8 gap-2.5",
        md: "px-6 py-12 gap-3",
        lg: "px-8 py-16 gap-4",
      },
    },
    defaultVariants: {
      variant: "standalone",
      size: "md",
    },
  },
);

export interface EmptyStateProps
  extends React.ComponentProps<"section">, VariantProps<typeof emptyStateVariants> {
  icon?: React.ReactNode;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}

export function EmptyState({
  icon,
  title = "Chưa có dữ liệu",
  description,
  action,
  variant,
  size,
  className,
  ref,
  ...props
}: EmptyStateProps) {
  return (
    <section
      ref={ref}
      aria-live="polite"
      className={cn(emptyStateVariants({ variant, size, className }))}
      {...props}
    >
      <div className="flex size-11 items-center justify-center rounded-lg bg-secondary text-muted-foreground">
        {icon ?? <Inbox className="size-6" aria-hidden="true" />}
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-card-title text-foreground">{title}</h3>
        {description && <p className="text-body text-muted-foreground">{description}</p>}
      </div>
      {action && (
        <div className="pt-1 flex flex-wrap items-center justify-center gap-2">{action}</div>
      )}
    </section>
  );
}
