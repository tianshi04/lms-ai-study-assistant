import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Divider } from "./Divider";

// Material Design 3 Card Specs & Measurements:
// - Shape: 12dp corner radius (rounded-xl / rounded-2xl)
// - Left/right padding: 16dp (px-4 / p-6)
// - Padding between cards: 8dp max (gap-2 / space-y-2)
// - Label text alignment: Start-aligned (text-left)
// 1. Elevated Card: bg-surface-container-low, Level 1 shadow-xs resting, Level 2 hover:shadow-md, Level 1 active:shadow-xs, Level 4 aria-grabbed:shadow-xl, Level 0 disabled:shadow-none
// 2. Filled Card: bg-surface-container-highest, Level 0 shadow-none resting, Level 1 hover:shadow-xs, Level 4 aria-grabbed:shadow-xl
// 3. Outlined Card: bg-surface-container-lowest, border border-outline-variant, Level 0 shadow-none resting, Level 1 hover:shadow-xs, Level 4 aria-grabbed:shadow-xl
export const cardVariants = cva(
  "rounded-xl sm:rounded-2xl transition-[box-shadow,border-color,translate,background-color] duration-[var(--duration-fast)] ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 p-4 sm:p-6 text-left shrink-0 relative overflow-hidden",
  {
    variants: {
      variant: {
        elevated:
          "bg-surface-container-low text-on-surface shadow-xs aria-grabbed:shadow-xl disabled:shadow-none data-disabled:shadow-none disabled:opacity-38 data-disabled:opacity-38 border-none",
        filled:
          "bg-surface-container-highest text-on-surface shadow-none aria-grabbed:shadow-xl disabled:opacity-38 data-disabled:opacity-38 border-none",
        outlined:
          "bg-surface-container-lowest text-on-surface border border-outline-variant shadow-none aria-grabbed:shadow-xl disabled:opacity-38 data-disabled:opacity-38",
      },
      interactive: {
        false: "",
        true: "cursor-pointer hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 active:shadow-xs",
      },
    },
    defaultVariants: {
      variant: "elevated",
      interactive: false,
    },
  },
);

export interface CardProps extends React.ComponentProps<"div">, VariantProps<typeof cardVariants> {
  render?: React.ReactNode;
}

function CardComponent({
  className,
  variant,
  interactive,
  render,
  children,
  ref,
  ...props
}: CardProps) {
  const compClasses = cn(cardVariants({ variant, interactive, className }));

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
    <div ref={ref} className={compClasses} {...props}>
      {children}
    </div>
  );
}

function CardHeader({ className, ref, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      ref={ref}
      className={cn("flex flex-col space-y-1.5 pb-4 text-left", className)}
      {...props}
    />
  );
}

function CardTitle({ className, ref, children, ...props }: React.ComponentProps<"h3">) {
  return (
    <h3
      ref={ref}
      className={cn(
        "text-lg font-bold leading-none tracking-tight text-on-surface text-left",
        className,
      )}
      {...props}
    >
      {children}
    </h3>
  );
}

function CardDescription({ className, ref, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      ref={ref}
      className={cn("text-sm text-on-surface-variant text-left", className)}
      {...props}
    />
  );
}

function CardContent({ className, ref, ...props }: React.ComponentProps<"div">) {
  return <div ref={ref} className={cn("pt-0 text-left", className)} {...props} />;
}

function CardFooter({ className, ref, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      ref={ref}
      className={cn("flex items-center pt-4 border-t border-outline-variant/50", className)}
      {...props}
    />
  );
}

export interface CardMediaProps extends React.ComponentProps<"div"> {
  aspect?: "video" | "square" | "wide" | "banner";
  scrim?: boolean;
}

function CardMedia({
  className,
  aspect = "video",
  scrim = false,
  children,
  ref,
  ...props
}: CardMediaProps) {
  const aspectClass =
    aspect === "square"
      ? "aspect-square"
      : aspect === "wide"
        ? "aspect-[21/9]"
        : aspect === "banner"
          ? "aspect-[3/1]"
          : "aspect-video";

  return (
    <div
      ref={ref}
      className={cn(
        "-mx-4 sm:-mx-6 -mt-4 sm:-mt-6 mb-4 overflow-hidden relative bg-muted",
        aspectClass,
        className,
      )}
      {...props}
    >
      {children}
      {scrim && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none"
        />
      )}
    </div>
  );
}

export interface CardDividerProps extends React.ComponentProps<typeof Divider> {
  inset?: boolean;
}

function CardDivider({ className, inset = false, ref, ...props }: CardDividerProps) {
  return (
    <Divider
      ref={ref}
      variant={inset ? "inset" : "full-width"}
      className={cn("my-4 bg-outline-variant/50", !inset && "-mx-4 sm:-mx-6 w-auto", className)}
      {...props}
    />
  );
}

export const Card = Object.assign(CardComponent, {
  Header: CardHeader,
  Title: CardTitle,
  Description: CardDescription,
  Content: CardContent,
  Footer: CardFooter,
  Media: CardMedia,
  Divider: CardDivider,
});
