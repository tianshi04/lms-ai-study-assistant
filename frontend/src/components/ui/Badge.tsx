import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// M3 Badge Measurements:
// Small badge: 6dp x 6dp (h-[6px] w-[6px]), 3dp corner radius (rounded-full)
// Large badge: 16dp height (h-4), 16dp min-width (min-w-4), 34dp max width (max-w-[34px]), 8dp corner radius (rounded-full), 4dp padding (px-1)
export const badgeVariants = cva(
  "inline-flex items-center justify-center font-medium transition-colors duration-[var(--duration-fast)] ease-m3-emphasized shrink-0 select-none",
  {
    variants: {
      variant: {
        error: "bg-error text-on-error",
        primary: "bg-primary text-on-primary",
        secondary: "bg-secondary-container text-on-secondary-container",
        tertiary: "bg-tertiary-container text-on-tertiary-container",
        outlined: "bg-surface-container-high text-on-surface-variant border border-outline-variant",
        success: "bg-success text-success-foreground",
        warning: "bg-warning text-warning-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        muted: "bg-muted text-muted-foreground border border-border",
      },
      size: {
        dot: "h-[6px] w-[6px] p-0 rounded-full", // Small Badge: 6dp x 6dp, 3dp corner radius, no text
        counter:
          "h-4 min-w-4 max-w-[34px] px-1 rounded-full text-[11px] font-medium leading-none tracking-tight overflow-hidden whitespace-nowrap", // Counter Badge: max 34px
        sm: "min-h-5 px-2 py-0.5 rounded-full text-xs font-semibold leading-tight whitespace-nowrap w-fit",
        large:
          "min-h-5 px-2.5 py-0.5 rounded-full text-xs font-semibold leading-tight whitespace-nowrap w-fit",
        pill: "px-2.5 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap",
      },
    },
    compoundVariants: [
      {
        variant: "success",
        size: ["sm", "large", "pill"],
        className:
          "gap-1.5 bg-surface-container-low text-on-surface border border-outline-variant before:w-1.5 before:h-1.5 before:rounded-full before:bg-success before:shrink-0 before:content-[''] has-[svg]:before:hidden",
      },
      {
        variant: "warning",
        size: ["sm", "large", "pill"],
        className:
          "gap-1.5 bg-surface-container-low text-on-surface border border-outline-variant before:w-1.5 before:h-1.5 before:rounded-full before:bg-warning before:shrink-0 before:content-[''] has-[svg]:before:hidden",
      },
      {
        variant: "destructive",
        size: ["sm", "large", "pill"],
        className:
          "gap-1.5 bg-surface-container-low text-on-surface border border-outline-variant before:w-1.5 before:h-1.5 before:rounded-full before:bg-destructive before:shrink-0 before:content-[''] has-[svg]:before:hidden",
      },
    ],
    defaultVariants: {
      variant: "outlined",
      size: "large",
    },
  },
);

export interface BadgeProps
  extends React.ComponentProps<"span">, VariantProps<typeof badgeVariants> {
  dot?: boolean;
  render?: React.ReactNode;
}

export function Badge({
  className,
  variant = "outlined",
  size,
  dot = false,
  render,
  children,
  ref,
  ...props
}: BadgeProps) {
  const activeSize = dot ? "dot" : (size ?? "large");
  const compClasses = cn(badgeVariants({ variant, size: activeSize, className }));

  if (render && React.isValidElement(render)) {
    const element = render as React.ReactElement<any>;
    return React.cloneElement(element, {
      ...props,
      ...element.props,
      ref,
      className: cn(compClasses, element.props.className),
      children: children ?? element.props.children,
    });
  }

  return (
    <span ref={ref} className={compClasses} {...props}>
      {!dot && children}
    </span>
  );
}
