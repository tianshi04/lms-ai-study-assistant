import * as React from "react";
import { Collapsible as BaseCollapsible } from "@base-ui/react/collapsible";
import { cn } from "@/lib/utils";

export const Collapsible = Object.assign(BaseCollapsible.Root, {
  Root: BaseCollapsible.Root,
  Trigger: CollapsibleTrigger,
  Panel: CollapsibleContent,
  Content: CollapsibleContent,
});

function CollapsibleTrigger({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseCollapsible.Trigger>) {
  return (
    <BaseCollapsible.Trigger
      ref={ref}
      className={cn(
        "flex w-full items-center justify-between font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-md cursor-pointer",
        className,
      )}
      {...props}
    />
  );
}

function CollapsibleContent({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseCollapsible.Panel>) {
  return (
    <BaseCollapsible.Panel
      ref={ref}
      className={cn(
        "h-[var(--collapsible-panel-height)] overflow-hidden transition-[height,opacity] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-in-quick)]",
        className,
      )}
      {...props}
    />
  );
}
