import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/Spinner";

/** Unstyled interactive button primitive wrapping Base UI for custom clickable surfaces (cards, bars, segmented controls). */
export const ButtonPrimitive = BaseButton;

export const buttonVariants = cva(
  "inline-flex items-center justify-center text-center font-medium transition-[background-color,color,border-color,border-radius,box-shadow,transform,scale,opacity,filter] duration-[200ms] ease-m3-emphasized focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 active:scale-[0.98] disabled:active:scale-100 data-disabled:active:scale-100 disabled:opacity-38 data-disabled:opacity-38 disabled:pointer-events-none data-disabled:pointer-events-none cursor-pointer select-none relative",
  {
    variants: {
      variant: {
        filled: "bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-active",
        tonal:
          "bg-secondary-container text-on-secondary-container hover:brightness-95 active:brightness-90",
        elevated:
          "bg-surface-container-low text-primary shadow-xs hover:shadow-md hover:bg-surface-container active:shadow-xs disabled:shadow-none data-disabled:shadow-none",
        outlined:
          "border border-input text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/60 hover:border-outline/70 active:bg-surface-container-high",
        text: "text-primary hover:bg-primary/10 active:bg-primary/15",
        ghost:
          "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/70 active:bg-surface-container-highest",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active",
      },
      size: {
        xs: "min-h-8 px-3 py-1.5 text-xs gap-1.5 [&_svg]:size-3.5 active:rounded-md",
        sm: "min-h-9 px-3.5 py-1.5 text-[13px] font-medium gap-1.5 [&_svg]:size-4 active:rounded-md",
        md: "min-h-10 px-4 py-2 text-sm font-semibold gap-2 [&_svg]:size-4 active:rounded-lg",
        lg: "min-h-12 px-5 py-2.5 text-sm sm:text-[15px] font-semibold gap-2 [&_svg]:size-5 active:rounded-xl",
        xl: "min-h-14 px-7 py-3 text-base font-bold gap-2.5 [&_svg]:size-5 active:rounded-xl",
      },
    },
    defaultVariants: {
      variant: "filled",
      size: "md",
    },
  },
);

// Round (pill) shape corner radius map matched to half-height so CSS transitions
// smoothly over the full 200ms instead of snapping across 9999px -> 8px.
const roundShapeMap = {
  xs: "rounded-xl", // 16px (32px height)
  sm: "rounded-2xl", // 24px (36px height)
  md: "rounded-2xl", // 24px (40px height)
  lg: "rounded-2xl", // 24px (48px height)
  xl: "rounded-3xl", // 28px (56px height)
};

// Square shape corner radius map per M3 Spec: XS/S -> 12dp, M -> 16dp, L/XL -> 28dp
const squareShapeMap = {
  xs: "rounded-lg", // 12dp
  sm: "rounded-lg", // 12dp
  md: "rounded-xl", // 16dp
  lg: "rounded-3xl", // 28dp
  xl: "rounded-3xl", // 28dp
};

const toggleStyles: Record<
  NonNullable<VariantProps<typeof buttonVariants>["variant"]>,
  { selected: string; unselected: string }
> = {
  elevated: {
    unselected:
      "bg-surface-container-low text-primary hover:bg-surface-container active:bg-surface-container-high",
    selected: "bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-active",
  },
  filled: {
    unselected:
      "bg-surface-container text-on-surface-variant hover:bg-surface-container-high active:bg-surface-container-highest",
    selected: "bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-active",
  },
  tonal: {
    unselected:
      "bg-secondary-container text-on-secondary-container hover:brightness-95 active:brightness-90",
    selected: "bg-secondary text-on-secondary hover:brightness-95 active:brightness-90",
  },
  outlined: {
    unselected:
      "border border-outline text-on-surface-variant hover:bg-primary/10 active:bg-primary/15",
    selected:
      "bg-inverse-surface text-inverse-on-surface border-transparent hover:brightness-110 active:brightness-125",
  },
  text: {
    unselected: "text-primary hover:bg-primary/10 active:bg-primary/15",
    selected:
      "bg-primary-container text-on-primary-container hover:brightness-95 active:brightness-90",
  },
  ghost: {
    unselected:
      "text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/70 active:bg-surface-container-highest",
    selected:
      "bg-secondary-container text-on-secondary-container hover:brightness-95 active:brightness-90",
  },
  destructive: {
    unselected:
      "bg-destructive/10 text-destructive hover:bg-destructive/15 active:bg-destructive/20",
    selected:
      "bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active",
  },
};

const iconOnlySizeMap = {
  xs: "size-8 p-0 shrink-0",
  sm: "size-9 p-0 shrink-0",
  md: "size-10 p-0 shrink-0",
  lg: "size-12 p-0 shrink-0",
  xl: "size-14 p-0 shrink-0",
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
  shape = "round",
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

  // Shape resolution per M3 Inversion Rule:
  // - If shape="round": unselected = round (rounded-full), selected = square (12/16/28dp)
  // - If shape="square": unselected = square (12/16/28dp), selected = round (rounded-full)
  const isSquareState =
    (!isToggle && shape === "square") ||
    (isToggle && ((shape === "round" && selected) || (shape === "square" && !selected)));

  const shapeClass = isSquareState ? squareShapeMap[activeSize] : roundShapeMap[activeSize];
  const normalizedClassName =
    typeof className === "string"
      ? className
          .replace(/(^|\s)rounded-full(?=\s|$)/g, `$1${roundShapeMap[activeSize]}`)
          .replace(/(^|\s)transition-colors(?=\s|$)/g, "$1")
      : className;

  const compClasses = cn(
    buttonVariants({ variant: activeVariant, size: activeSize }),
    shapeClass,
    isToggle && toggleStyleClass,
    iconOnly && iconOnlySizeMap[activeSize],
    expandedTouchTarget &&
      "before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-['']",
    normalizedClassName,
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
