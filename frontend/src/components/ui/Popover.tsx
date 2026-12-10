import * as React from "react";
import { Popover as BasePopover } from "@base-ui/react/popover";
import { cn } from "@/lib/utils";

function PopoverContent({
  className,
  children,
  sideOffset = 8,
  align = "end",
  ref,
  ...props
}: React.ComponentProps<typeof BasePopover.Popup> & {
  sideOffset?: number;
  align?: "start" | "center" | "end";
}) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner
        sideOffset={sideOffset}
        align={align}
        className="z-dropdown outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BasePopover.Popup
          ref={ref}
          className={cn(
            "w-80 sm:w-[400px] rounded-3xl bg-surface-container-high text-on-surface border border-outline-variant/60 shadow-2xl overflow-hidden overscroll-contain outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring origin-[var(--transform-origin)] will-change-[opacity,scale] transition-[opacity,scale,transform] duration-[var(--duration-fast)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:ease-[var(--ease-default)]",
            className,
          )}
          {...props}
        >
          {children}
        </BasePopover.Popup>
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}

export const Popover = Object.assign(BasePopover.Root, {
  Root: BasePopover.Root,
  Trigger: BasePopover.Trigger,
  Portal: BasePopover.Portal,
  Positioner: BasePopover.Positioner,
  Popup: PopoverContent,
  Content: PopoverContent,
  Close: BasePopover.Close,
  Arrow: BasePopover.Arrow,
  Title: BasePopover.Title,
  Description: BasePopover.Description,
});
