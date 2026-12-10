import * as React from "react";
import { NavigationMenu as BaseNavigationMenu } from "@base-ui/react/navigation-menu";
import { cn } from "@/lib/utils";

function NavigationMenuList({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseNavigationMenu.List>) {
  return (
    <BaseNavigationMenu.List
      ref={ref}
      className={cn("flex items-center gap-1 list-none m-0 p-0", className)}
      {...props}
    />
  );
}

function NavigationMenuItem({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseNavigationMenu.Item>) {
  return <BaseNavigationMenu.Item ref={ref} className={cn("relative", className)} {...props} />;
}

function NavigationMenuTrigger({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseNavigationMenu.Trigger>) {
  return (
    <BaseNavigationMenu.Trigger
      ref={ref}
      className={cn(
        "inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium transition-colors cursor-pointer text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 data-[popup-open]:bg-secondary-container data-[popup-open]:text-on-secondary-container",
        className,
      )}
      {...props}
    />
  );
}

function NavigationMenuContent({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseNavigationMenu.Content>) {
  return (
    <BaseNavigationMenu.Content
      ref={ref}
      className={cn(
        "absolute top-full left-0 mt-2 min-w-[200px] p-2 rounded-2xl bg-surface-container-highest border border-outline-variant shadow-lg z-dropdown origin-top-left will-change-[opacity,scale] transition-[opacity,scale,transform] duration-[var(--duration-fast)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:ease-[var(--ease-default)] focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
}

function NavigationMenuLink({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseNavigationMenu.Link>) {
  return (
    <BaseNavigationMenu.Link
      ref={ref}
      className={cn(
        "block px-3 py-2 rounded-xl text-sm font-medium transition-colors text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
        className,
      )}
      {...props}
    />
  );
}

export const NavigationMenu = Object.assign(BaseNavigationMenu.Root, {
  Root: BaseNavigationMenu.Root,
  List: NavigationMenuList,
  Item: NavigationMenuItem,
  Trigger: NavigationMenuTrigger,
  Content: NavigationMenuContent,
  Link: NavigationMenuLink,
  Portal: BaseNavigationMenu.Portal,
  Viewport: BaseNavigationMenu.Viewport,
});
