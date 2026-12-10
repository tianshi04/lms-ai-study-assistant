import * as React from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import { cn } from "@/lib/utils";

export interface TooltipContentProps extends React.ComponentProps<typeof BaseTooltip.Positioner> {
  children?: React.ReactNode;
}

function TooltipContent({
  className,
  children,
  sideOffset = 4,
  ref,
  ...props
}: TooltipContentProps) {
  return (
    <BaseTooltip.Portal>
      <BaseTooltip.Positioner
        sideOffset={sideOffset}
        ref={ref}
        className="z-dropdown outline-none"
        {...props}
      >
        <BaseTooltip.Popup
          className={cn(
            "overflow-hidden rounded-md bg-inverse-surface px-3 py-1.5 text-xs font-medium text-inverse-on-surface shadow-md origin-[var(--transform-origin)] will-change-[opacity,scale] transition-[opacity,scale,transform] duration-[var(--duration-fast)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.96] data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:ease-[var(--ease-default)]",
            className,
          )}
        >
          {children}
          <BaseTooltip.Arrow className="fill-inverse-surface" />
        </BaseTooltip.Popup>
      </BaseTooltip.Positioner>
    </BaseTooltip.Portal>
  );
}

export interface SimpleTooltipProps {
  content: React.ReactNode;
  children: React.ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}

function SimpleTooltipComponent({ content, children, side = "top" }: SimpleTooltipProps) {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger
        render={React.isValidElement(children) ? (children as React.ReactElement<any>) : undefined}
      >
        {React.isValidElement(children) ? undefined : children}
      </BaseTooltip.Trigger>
      <TooltipContent side={side}>{content}</TooltipContent>
    </BaseTooltip.Root>
  );
}

export const Tooltip = Object.assign(SimpleTooltipComponent, {
  Provider: BaseTooltip.Provider,
  Root: BaseTooltip.Root,
  Trigger: BaseTooltip.Trigger,
  Portal: BaseTooltip.Portal,
  Positioner: BaseTooltip.Positioner,
  Popup: TooltipContent,
  Content: TooltipContent,
  Arrow: BaseTooltip.Arrow,
});
