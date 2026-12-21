import * as React from "react";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { cn } from "@/lib/utils";

const MenuRoot = BaseMenu.Root;
const MenuTrigger = BaseMenu.Trigger;
const MenuPortal = BaseMenu.Portal;
const MenuPositioner = BaseMenu.Positioner;
const MenuGroup = BaseMenu.Group;

function MenuSeparator({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseMenu.Separator>) {
  return (
    <BaseMenu.Separator ref={ref} className={cn("my-1 h-px bg-border/80", className)} {...props} />
  );
}

interface DropdownMenuContentProps extends React.ComponentProps<typeof BaseMenu.Popup> {
  sideOffset?: number;
  align?: "start" | "center" | "end";
}

function DropdownMenuContent({
  className,
  children,
  sideOffset = 12,
  align = "end",
  ref,
  ...props
}: DropdownMenuContentProps) {
  return (
    <MenuPortal>
      <BaseMenu.Positioner
        sideOffset={sideOffset}
        align={align}
        className="z-dropdown outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BaseMenu.Popup
          ref={ref}
          className={cn(
            "min-w-40 overflow-hidden overscroll-contain rounded-xl bg-popover text-foreground p-1.5 shadow-lg border border-border origin-[var(--transform-origin)] will-change-[opacity,scale] transition-[opacity,scale,transform] duration-[var(--duration-fast)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:ease-[var(--ease-default)]",
            className,
          )}
          {...props}
        >
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </MenuPortal>
  );
}

interface DropdownMenuItemProps extends React.ComponentProps<typeof BaseMenu.Item> {
  destructive?: boolean;
}

function DropdownMenuItem({
  className,
  destructive = false,
  ref,
  render,
  nativeButton,
  ...props
}: DropdownMenuItemProps) {
  const isNativeButton = nativeButton ?? false;

  return (
    <BaseMenu.Item
      ref={ref}
      render={render}
      nativeButton={isNativeButton}
      className={cn(
        "relative flex cursor-pointer select-none items-center justify-start gap-2.5 rounded-lg px-3 py-2 text-sm font-medium outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-[var(--duration-fast)] ease-default",
        destructive
          ? "text-destructive hover:bg-destructive/10 data-[highlighted]:bg-destructive/10"
          : "text-foreground hover:bg-accent data-[highlighted]:bg-accent",
        className,
      )}
      {...props}
    />
  );
}

const MenuContent = DropdownMenuContent;
const MenuItem = DropdownMenuItem;

export const Menu = Object.assign(MenuRoot, {
  Root: MenuRoot,
  Trigger: MenuTrigger,
  Portal: MenuPortal,
  Positioner: MenuPositioner,
  Content: MenuContent,
  Item: MenuItem,
  Separator: MenuSeparator,
  Group: MenuGroup,
});

export const DropdownMenu = Menu;
