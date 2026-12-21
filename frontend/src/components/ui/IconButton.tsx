import * as React from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const iconButtonVariants = cva(
  "inline-flex items-center justify-center font-medium transition-[background-color,color,border-color,box-shadow,transform,scale,opacity,filter] duration-[140ms] ease-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 active:scale-[0.98] disabled:active:scale-100 data-disabled:active:scale-100 disabled:opacity-38 data-disabled:opacity-38 disabled:pointer-events-none data-disabled:pointer-events-none cursor-pointer select-none relative shrink-0",
  {
    variants: {
      variant: {
        standard:
          "text-muted-foreground hover:bg-muted-foreground/10 active:bg-muted-foreground/15",
        filled:
          "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active",
        tonal: "bg-secondary text-secondary-foreground hover:brightness-95 active:brightness-90",
        outlined:
          "border border-border-strong text-muted-foreground hover:bg-primary/10 active:bg-primary/15",
      },
      size: {
        xs: "h-7 [&_svg]:size-4 before:absolute before:content-['']", // Height 28px, Icon 16px
        sm: "h-9 [&_svg]:size-5 before:absolute before:content-['']", // Height 36px, Icon 20px (matches Button md)
        md: "h-11 [&_svg]:size-5", // Height 44px, Icon 20px
        lg: "h-14 [&_svg]:size-6", // Height 56px, Icon 24px
        xl: "h-16 [&_svg]:size-7", // Height 64px, Icon 28px
      },
    },
    defaultVariants: {
      variant: "standard",
      size: "sm",
    },
  },
);

// Measurements from official M3 Expressive Icon Button diagram:
// Default Width:  XS: 32dp, S: 40dp, M: 56dp, L: 96dp, XL: 136dp
// Narrow Width:   XS: 28dp, S: 32dp, M: 48dp, L: 64dp, XL: 104dp
// Wide Width:     XS: 40dp, S: 52dp, M: 72dp, L: 128dp, XL: 184dp
const widthMap: Record<
  "default" | "narrow" | "wide",
  Record<NonNullable<VariantProps<typeof iconButtonVariants>["size"]>, string>
> = {
  default: {
    xs: "w-7", // 28px
    sm: "w-9", // 36px
    md: "w-11", // 44px
    lg: "w-14", // 56px
    xl: "w-16", // 64px
  },
  narrow: {
    xs: "w-6", // 24px
    sm: "w-8", // 32px
    md: "w-10", // 40px
    lg: "w-12", // 48px
    xl: "w-14", // 56px
  },
  wide: {
    xs: "w-9", // 36px
    sm: "w-11", // 44px
    md: "w-14", // 56px
    lg: "w-16", // 64px
    xl: "w-20", // 80px
  },
};

// Target Size Inset bounds per M3 Accessibility Diagram:
// XS (32dp visual height): Target area = 48x48dp
// S (40dp visual height): Target area = 48x48dp (or 48x52dp for wide width)
const targetInsetMap: Record<
  "default" | "narrow" | "wide",
  Record<NonNullable<VariantProps<typeof iconButtonVariants>["size"]>, string>
> = {
  default: {
    xs: "before:inset-y-[-8px] before:inset-x-[-8px]", // 48x48dp
    sm: "before:inset-y-[-4px] before:inset-x-[-4px]", // 48x48dp
    md: "",
    lg: "",
    xl: "",
  },
  narrow: {
    xs: "before:inset-y-[-8px] before:inset-x-[-10px]", // 48x48dp
    sm: "before:inset-y-[-4px] before:inset-x-[-8px]", // 48x48dp
    md: "",
    lg: "",
    xl: "",
  },
  wide: {
    xs: "before:inset-y-[-8px] before:inset-x-[-4px]", // 48x48dp
    sm: "before:inset-y-[-4px] before:inset-x-0", // 48x52dp
    md: "",
    lg: "",
    xl: "",
  },
};

const roundShapeMap = {
  xs: "rounded-full",
  sm: "rounded-full",
  md: "rounded-full",
  lg: "rounded-full",
  xl: "rounded-full",
};

const squareShapeMap = {
  xs: "rounded-md", // 6px
  sm: "rounded-lg", // 8px
  md: "rounded-lg", // 8px
  lg: "rounded-xl", // 12px
  xl: "rounded-xl", // 12px
};

const toggleStyles: Record<
  NonNullable<VariantProps<typeof iconButtonVariants>["variant"]>,
  { selected: string; unselected: string }
> = {
  standard: {
    unselected: "text-muted-foreground hover:bg-muted-foreground/10 active:bg-muted-foreground/15",
    selected: "text-primary hover:bg-primary/10 active:bg-primary/15",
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
};

export interface IconButtonProps
  extends React.ComponentProps<typeof BaseButton>, VariantProps<typeof iconButtonVariants> {
  selected?: boolean;
  shape?: "round" | "square";
  width?: "default" | "narrow" | "wide";
}

export function IconButton({
  className,
  variant,
  size,
  selected,
  shape = "square",
  width = "default",
  disabled,
  children,
  ref,
  render,
  nativeButton,
  ...props
}: IconButtonProps) {
  const activeVariant = variant ?? "standard";
  const activeSize = size ?? "sm";

  const isToggle = typeof selected === "boolean";
  const toggleStyleClass = isToggle
    ? selected
      ? toggleStyles[activeVariant].selected
      : toggleStyles[activeVariant].unselected
    : "";

  const shapeClass = shape === "round" ? roundShapeMap[activeSize] : squareShapeMap[activeSize];
  const widthClass = widthMap[width][activeSize];
  const targetInsetClass = targetInsetMap[width][activeSize];

  const compClasses = cn(
    iconButtonVariants({ variant: activeVariant, size: activeSize }),
    widthClass,
    targetInsetClass,
    shapeClass,
    isToggle && toggleStyleClass,
    className,
  );

  const isNativeButton = nativeButton ?? (render ? false : true);

  return (
    <BaseButton
      ref={ref}
      render={render}
      nativeButton={isNativeButton}
      className={compClasses}
      disabled={disabled}
      aria-pressed={isToggle ? selected : undefined}
      {...props}
    >
      {children}
    </BaseButton>
  );
}
