import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/Spinner";

/** Unstyled interactive button primitive wrapping Base UI for custom clickable surfaces (cards, bars, segmented controls). */
export const ButtonPrimitive = BaseButton;

export const buttonVariants = cva(
  "inline-flex items-center justify-center text-center font-medium transition-[background-color,color,border-color,box-shadow,transform,scale,opacity,filter] duration-[140ms] ease-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 active:scale-[0.98] disabled:active:scale-100 data-disabled:active:scale-100 disabled:opacity-38 data-disabled:opacity-38 disabled:pointer-events-none data-disabled:pointer-events-none cursor-pointer select-none relative",
  {
    variants: {
      variant: {
        filled:
          "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active",
        tonal: "bg-secondary text-secondary-foreground hover:brightness-95 active:brightness-90",
        elevated:
          "bg-muted text-primary shadow-xs hover:shadow-md hover:bg-secondary active:shadow-xs disabled:shadow-none data-disabled:shadow-none",
        outlined:
          "border border-input text-muted-foreground hover:text-foreground hover:bg-popover/60 hover:border-border-strong/70 active:bg-popover",
        text: "text-primary hover:bg-primary/10 active:bg-primary/15",
        ghost: "text-muted-foreground hover:text-foreground hover:bg-popover/70 active:bg-accent",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active",
      },
      size: {
        xs: "min-h-7 px-2.5 py-1 text-xs gap-1.5 [&_svg]:size-3.5",
        sm: "min-h-8 px-3 py-1 text-xs font-medium gap-1.5 [&_svg]:size-3.5",
        md: "min-h-9 px-3.5 py-1.5 text-sm font-semibold gap-2 [&_svg]:size-4",
        lg: "min-h-11 px-5 py-2 text-sm sm:text-[15px] font-semibold gap-2 [&_svg]:size-4",
        xl: "min-h-12 px-6 py-2.5 text-base font-bold gap-2.5 [&_svg]:size-5",
      },
    },
    defaultVariants: {
      variant: "filled",
      size: "md",
    },
  },
);

// Pill shape for explicit opt-in (e.g. chips, avatar controls, floating actions)
const roundShapeMap = {
  xs: "rounded-full",
  sm: "rounded-full",
  md: "rounded-full",
  lg: "rounded-full",
  xl: "rounded-full",
};

// Web-standard default rectangular corner radius scale (6px / 8px / 12px)
const squareShapeMap = {
  xs: "rounded-md", // 6px
  sm: "rounded-lg", // 8px
  md: "rounded-lg", // 8px
  lg: "rounded-lg", // 8px
  xl: "rounded-xl", // 12px
};

const toggleStyles: Record<
  NonNullable<VariantProps<typeof buttonVariants>["variant"]>,
  { selected: string; unselected: string }
> = {
  elevated: {
    unselected: "bg-muted text-primary hover:bg-secondary active:bg-popover",
    selected: "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active",
  },
  filled: {
    unselected: "bg-secondary text-muted-foreground hover:bg-popover active:bg-accent",
    selected: "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active",
  },
  tonal: {
    unselected: "bg-secondary text-secondary-foreground hover:brightness-95 active:brightness-90",
    selected: "bg-secondary text-secondary-foreground hover:brightness-95 active:brightness-90",
  },
  outlined: {
    unselected:
      "border border-border-strong text-muted-foreground hover:bg-primary/10 active:bg-primary/15",
    selected:
      "bg-foreground text-background border-transparent hover:brightness-110 active:brightness-125",
  },
  text: {
    unselected: "text-primary hover:bg-primary/10 active:bg-primary/15",
    selected:
      "bg-primary-soft text-primary-soft-foreground hover:brightness-95 active:brightness-90",
  },
  ghost: {
    unselected: "text-muted-foreground hover:text-foreground hover:bg-popover/70 active:bg-accent",
    selected: "bg-secondary text-secondary-foreground hover:brightness-95 active:brightness-90",
  },
  destructive: {
    unselected:
      "bg-destructive/10 text-destructive hover:bg-destructive/15 active:bg-destructive/20",
    selected:
      "bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active",
  },
};

const iconOnlySizeMap = {
  xs: "size-7 p-0 shrink-0",
  sm: "size-8 p-0 shrink-0",
  md: "size-9 p-0 shrink-0",
  lg: "size-11 p-0 shrink-0",
  xl: "size-12 p-0 shrink-0",
};

const loadingSpinnerSizeMap = {
  xs: 14,
  sm: 15,
  md: 16,
  lg: 18,
  xl: 20,
} as const;

export interface ButtonProps
  extends React.ComponentProps<typeof BaseButton>, VariantProps<typeof buttonVariants> {
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  iconOnly?: boolean;
  selected?: boolean;
  shape?: "round" | "square";
  expandedTouchTarget?: boolean;
  /** Displays a loading.dev Arc spinner while preserving button width and disabling interaction. */
  loading?: boolean;
  /** Optional Vietnamese label replacing children while `loading` is true. */
  loadingText?: string;
}

export function Button({
  className,
  variant,
  size,
  leadingIcon,
  trailingIcon,
  iconOnly = false,
  selected,
  shape = "square",
  expandedTouchTarget = false,
  loading = false,
  loadingText,
  disabled,
  children,
  ref,
  render,
  nativeButton,
  ...props
}: ButtonProps) {
  const activeVariant = variant ?? "filled";
  const activeSize = size ?? "md";

  const isToggle = typeof selected === "boolean";
  const toggleStyleClass = isToggle
    ? selected
      ? toggleStyles[activeVariant].selected
      : toggleStyles[activeVariant].unselected
    : "";

  const shapeClass = shape === "round" ? roundShapeMap[activeSize] : squareShapeMap[activeSize];

  const compClasses = cn(
    buttonVariants({ variant: activeVariant, size: activeSize }),
    shapeClass,
    isToggle && toggleStyleClass,
    iconOnly && iconOnlySizeMap[activeSize],
    expandedTouchTarget &&
      "before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-['']",
    className,
  );

  const isNativeButton = nativeButton ?? (render ? false : true);

  const isDisabled = Boolean(disabled || loading);
  const spinnerSize = loadingSpinnerSizeMap[activeSize];

  return (
    <BaseButton
      ref={ref}
      render={render}
      nativeButton={isNativeButton}
      className={compClasses}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      aria-pressed={isToggle ? selected : undefined}
      {...props}
    >
      {loading && loadingText ? (
        <>
          <Spinner variant="arc" size={spinnerSize} />
          <span>{loadingText}</span>
        </>
      ) : loading ? (
        <>
          <span className="inline-flex items-center justify-center gap-inherit opacity-0 select-none pointer-events-none">
            {leadingIcon && <span className="inline-flex shrink-0">{leadingIcon}</span>}
            {children}
            {trailingIcon && <span className="inline-flex shrink-0">{trailingIcon}</span>}
          </span>
          <span className="absolute inset-0 inline-flex items-center justify-center">
            <Spinner variant="arc" size={spinnerSize} />
          </span>
        </>
      ) : (
        <>
          {leadingIcon && <span className="inline-flex shrink-0">{leadingIcon}</span>}
          {children}
          {trailingIcon && <span className="inline-flex shrink-0">{trailingIcon}</span>}
        </>
      )}
    </BaseButton>
  );
}
