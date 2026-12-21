import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { Divider } from "./Divider";

// Web Academic Calm Card Specs (Flat Tonal + 1px Hairline):
// - Shape: 12px corner radius (rounded-xl)
// - Default variant: outlined (bg-card + 1px border-border, shadow-none)
export const cardVariants = cva(
  "rounded-xl transition-[box-shadow,border-color,background-color] duration-[var(--duration-fast)] ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 p-4 sm:p-5 text-left shrink-0 relative overflow-hidden",
  {
    variants: {
      variant: {
        outlined:
          "bg-card text-card-foreground border border-border shadow-none aria-grabbed:shadow-lg disabled:opacity-38 data-disabled:opacity-38",
        elevated:
          "bg-muted text-foreground border border-border/70 shadow-2xs aria-grabbed:shadow-lg disabled:shadow-none data-disabled:shadow-none disabled:opacity-38 data-disabled:opacity-38",
        filled:
          "bg-secondary text-foreground border border-border/50 shadow-none aria-grabbed:shadow-lg disabled:opacity-38 data-disabled:opacity-38",
      },
      interactive: {
        false: "",
        true: "cursor-pointer hover:border-border-strong/70 hover:shadow-xs active:shadow-none",
      },
    },
    defaultVariants: {
      variant: "outlined",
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
        "text-lg font-bold leading-none tracking-tight text-foreground text-left",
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
    <p ref={ref} className={cn("text-sm text-muted-foreground text-left", className)} {...props} />
  );
}

function CardContent({ className, ref, ...props }: React.ComponentProps<"div">) {
  return <div ref={ref} className={cn("pt-0 text-left", className)} {...props} />;
}

function CardFooter({ className, ref, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      ref={ref}
      className={cn("flex items-center pt-4 border-t border-border/50", className)}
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
      className={cn("my-4 bg-border/50", !inset && "-mx-4 sm:-mx-6 w-auto", className)}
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
