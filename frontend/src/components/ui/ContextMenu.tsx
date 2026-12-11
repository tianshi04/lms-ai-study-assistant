import * as React from "react";
import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { cn } from "@/lib/utils";

const ContextMenuRoot = BaseContextMenu.Root;
const ContextMenuTrigger = BaseContextMenu.Trigger;
const ContextMenuPortal = BaseContextMenu.Portal;
const ContextMenuPositioner = BaseContextMenu.Positioner;
const ContextMenuGroup = BaseContextMenu.Group;

interface ContextMenuContentProps extends React.ComponentProps<typeof BaseContextMenu.Popup> {
  sideOffset?: number;
  alignOffset?: number;
}

function ContextMenuContent({
  className,
  children,
  sideOffset = 4,
  alignOffset = 2,
  ref,
  ...props
}: ContextMenuContentProps) {
  return (
    <ContextMenuPortal>
      <BaseContextMenu.Positioner
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        className="z-dropdown outline-none"
      >
        <BaseContextMenu.Popup
          ref={ref}
          className={cn(
            "min-w-44 overflow-hidden overscroll-contain rounded-2xl bg-surface-container-high text-on-surface p-1.5 shadow-lg border border-outline-variant origin-[var(--transform-origin)] will-change-[opacity,scale] transition-[opacity,scale,transform] duration-[var(--duration-fast)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:ease-[var(--ease-default)]",
            className,
          )}
          {...props}
        >
          {children}
        </BaseContextMenu.Popup>
      </BaseContextMenu.Positioner>
    </ContextMenuPortal>
  );
}

interface ContextMenuItemProps extends React.ComponentProps<typeof BaseContextMenu.Item> {
  destructive?: boolean;
}

function ContextMenuItem({
  className,
  destructive = false,
  ref,
  render,
  nativeButton,
  ...props
}: ContextMenuItemProps) {
  const isNativeButton = nativeButton ?? false;

  return (
    <BaseContextMenu.Item
      ref={ref}
      render={render}
      nativeButton={isNativeButton}
      className={cn(
        "relative flex cursor-pointer select-none items-center justify-start gap-2.5 rounded-xl px-3 py-2 text-xs font-medium outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors duration-[var(--duration-instant)] ease-[var(--ease-default)] data-[disabled]:opacity-40 data-[disabled]:pointer-events-none",
        destructive
          ? "text-destructive hover:bg-destructive/10 data-[highlighted]:bg-destructive/10"
          : "text-on-surface hover:bg-surface-container-highest data-[highlighted]:bg-surface-container-highest",
        className,
      )}
      {...props}
    />
  );
}

function ContextMenuSeparator({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseContextMenu.Separator>) {
  return (
    <BaseContextMenu.Separator
      ref={ref}
      className={cn("my-1 h-px bg-border/80", className)}
      {...props}
    />
  );
}

function ContextMenuGroupLabel({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseContextMenu.GroupLabel>) {
  return (
    <BaseContextMenu.GroupLabel
      ref={ref}
      className={cn("px-3 py-1.5 text-xs font-medium text-muted-foreground", className)}
      {...props}
    />
  );
}

export const ContextMenu = Object.assign(ContextMenuRoot, {
  Root: ContextMenuRoot,
  Trigger: ContextMenuTrigger,
  Portal: ContextMenuPortal,
  Positioner: ContextMenuPositioner,
  Content: ContextMenuContent,
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
  Group: ContextMenuGroup,
  GroupLabel: ContextMenuGroupLabel,
});
