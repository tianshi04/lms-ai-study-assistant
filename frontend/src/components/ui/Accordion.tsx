import * as React from "react";
import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const Accordion = Object.assign(BaseAccordion.Root, {
  Root: BaseAccordion.Root,
  Item: BaseAccordion.Item,
  Header: BaseAccordion.Header,
  Trigger: AccordionTrigger,
  Panel: AccordionContent,
  Content: AccordionContent,
});

function AccordionTrigger({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof BaseAccordion.Trigger>) {
  return (
    <BaseAccordion.Header className="flex">
      <BaseAccordion.Trigger
        ref={ref}
        className={cn(
          "flex flex-1 items-center justify-between py-4 px-1 font-medium transition-colors duration-[var(--duration-fast)] ease-m3-emphasized hover:no-underline text-foreground cursor-pointer group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-lg",
          className,
        )}
        {...props}
      >
        {children}
        <ChevronDown
          aria-hidden="true"
          className="h-4 w-4 shrink-0 transition-transform duration-[var(--duration-normal)] ease-m3-emphasized group-data-[panel-open]:rotate-180 text-muted-foreground"
        />
      </BaseAccordion.Trigger>
    </BaseAccordion.Header>
  );
}

function AccordionContent({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof BaseAccordion.Panel>) {
  return (
    <BaseAccordion.Panel
      ref={ref}
      className={cn(
        "h-[var(--accordion-panel-height)] overflow-hidden text-sm text-muted-foreground transition-[height,opacity] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:h-0 data-[starting-style]:opacity-0 data-[ending-style]:h-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)]",
        className,
      )}
      {...props}
    >
      <div className="pb-4 pt-0">{children}</div>
    </BaseAccordion.Panel>
  );
}
