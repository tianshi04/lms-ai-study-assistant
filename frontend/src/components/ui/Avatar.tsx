import * as React from "react";
import { Avatar as BaseAvatar } from "@base-ui/react/avatar";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { getAvatarDataUri } from "@/lib/avatar";

export const avatarVariants = cva("rounded-full object-cover shrink-0 select-none", {
  variants: {
    size: {
      sm: "size-7 text-xs",
      md: "size-9 text-sm",
      lg: "size-12 text-base",
    },
  },
  defaultVariants: {
    size: "md",
  },
});

export interface AvatarProps
  extends React.ComponentProps<typeof BaseAvatar.Root>, VariantProps<typeof avatarVariants> {
  name?: string;
  src?: string;
}

function AvatarComponent({
  name = "",
  src,
  size = "md",
  className = "",
  children,
  ref,
  ...props
}: AvatarProps) {
  const initials = name
    ? name
        .split(" ")
        .map((part) => part[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "?";

  const effectiveSrc = React.useMemo(() => {
    if (src) return src;
    if (name.trim()) return getAvatarDataUri(name.trim());
    return undefined;
  }, [src, name]);

  return (
    <BaseAvatar.Root
      ref={ref}
      className={cn(
        avatarVariants({ size }),
        "inline-flex items-center justify-center overflow-hidden outline-1 -outline-offset-1 outline-foreground/10 bg-primary text-primary-foreground font-bold",
        className,
      )}
      {...props}
    >
      {children ? (
        children
      ) : (
        <>
          {effectiveSrc && (
            <BaseAvatar.Image src={effectiveSrc} alt={name} className="size-full object-cover" />
          )}
          <BaseAvatar.Fallback className="flex size-full items-center justify-center font-bold">
            {initials}
          </BaseAvatar.Fallback>
        </>
      )}
    </BaseAvatar.Root>
  );
}

export const Avatar = Object.assign(AvatarComponent, {
  Root: BaseAvatar.Root,
  Image: BaseAvatar.Image,
  Fallback: BaseAvatar.Fallback,
});
