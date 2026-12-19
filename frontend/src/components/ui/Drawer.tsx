import * as React from "react";
import { Drawer as BaseDrawer } from "@base-ui/react/drawer";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const DrawerCopilotContext = React.createContext<boolean>(true);

const INTERACTIVE_OVERLAY_SELECTOR =
  '[data-ai-ignore="true"], [role="alertdialog"], [role="dialog"]';

function isEventInsideInteractiveOverlay(
  event: Event | undefined,
  checkActiveElement: boolean,
): boolean {
  if (event) {
    if ("relatedTarget" in event) {
      const related = (event as FocusEvent).relatedTarget;
      if (related instanceof Element && related.closest(INTERACTIVE_OVERLAY_SELECTOR)) {
        return true;
      }
    }
    if (event.target instanceof Element && event.target.closest(INTERACTIVE_OVERLAY_SELECTOR)) {
      return true;
    }
    if (typeof event.composedPath === "function") {
      for (const node of event.composedPath()) {
        if (node instanceof Element && node.matches(INTERACTIVE_OVERLAY_SELECTOR)) {
          return true;
        }
      }
    }
  }
  if (
    checkActiveElement &&
    typeof document !== "undefined" &&
    document.activeElement instanceof Element &&
    document.activeElement.closest(INTERACTIVE_OVERLAY_SELECTOR)
  ) {
    return true;
  }
  return false;
}

export interface DrawerRootProps extends React.ComponentProps<typeof BaseDrawer.Root> {
  /**
   * When true (default), the drawer coexists cleanly with the docked AI sidebar:
   * - Disables Base UI background `inert` so users can interact with the AI sidebar.
   * - Ignores outside-press/focus-out dismissals originating inside `[data-ai-ignore="true"]`.
   * - Shifts backdrop, viewport, and right-anchored drawer by `lg:right-[var(--ai-sidebar-width,0px)]`.
   */
  allowCopilot?: boolean;
}

function DrawerRoot({
  allowCopilot = true,
  modal,
  onOpenChange,
  children,
  ...props
}: DrawerRootProps) {
  const handleOpenChange: React.ComponentProps<typeof BaseDrawer.Root>["onOpenChange"] = (
    open,
    eventDetails,
  ) => {
    if (
      !open &&
      allowCopilot &&
      (eventDetails.reason === "outside-press" || eventDetails.reason === "focus-out") &&
      isEventInsideInteractiveOverlay(eventDetails.event, eventDetails.reason === "focus-out")
    ) {
      eventDetails.cancel();
      return;
    }
    onOpenChange?.(open, eventDetails);
  };

  return (
    <DrawerCopilotContext.Provider value={allowCopilot}>
      <BaseDrawer.Root modal={modal ?? !allowCopilot} onOpenChange={handleOpenChange} {...props}>
        {children}
      </BaseDrawer.Root>
    </DrawerCopilotContext.Provider>
  );
}

export const Drawer = Object.assign(DrawerRoot, {
  Root: DrawerRoot,
  Trigger: BaseDrawer.Trigger,
  Portal: BaseDrawer.Portal,
  Viewport: BaseDrawer.Viewport,
  Backdrop: DrawerBackdrop,
  Popup: DrawerContent,
  Content: DrawerContent,
  Header: DrawerHeader,
  Title: DrawerTitle,
  Description: DrawerDescription,
  Footer: DrawerFooter,
  Close: BaseDrawer.Close,
});

function DrawerBackdrop({
  className,
  allowCopilot: allowCopilotProp,
  ref,
  ...props
}: React.ComponentProps<typeof BaseDrawer.Backdrop> & {
  allowCopilot?: boolean;
}) {
  const ctxAllowCopilot = React.useContext(DrawerCopilotContext);
  const allowCopilot = allowCopilotProp ?? ctxAllowCopilot;

  return (
    <BaseDrawer.Backdrop
      ref={ref}
      className={cn(
        "fixed inset-y-0 left-0 right-0 bg-scrim/40 backdrop-blur-xs transition-[opacity,right] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)]",
        allowCopilot ? "z-sticky right-[var(--ai-sidebar-width,0px)]" : "z-modal",
        className,
      )}
      {...props}
    />
  );
}

export const drawerSideVariants = cva(
  "fixed z-modal bg-surface-container-low text-on-surface p-6 shadow-2xl overflow-y-auto overscroll-contain will-change-[translate,transform] transition-[translate,transform] duration-[var(--duration-slow)] ease-[var(--ease-out-expo)] data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b border-outline-variant rounded-b-2xl data-[starting-style]:-translate-y-full data-[ending-style]:-translate-y-full",
        bottom:
          "inset-x-0 bottom-0 border-t border-outline-variant rounded-t-2xl data-[starting-style]:translate-y-full data-[ending-style]:translate-y-full",
        left: "inset-y-0 left-0 h-full w-3/4 max-w-sm border-r border-outline-variant rounded-r-2xl data-[starting-style]:-translate-x-full data-[ending-style]:-translate-x-full",
        right:
          "inset-y-0 right-0 h-full w-3/4 max-w-sm border-l border-outline-variant rounded-l-2xl data-[starting-style]:translate-x-full data-[ending-style]:translate-x-full",
      },
    },
    defaultVariants: {
      side: "right",
    },
  },
);

export interface DrawerContentProps
  extends React.ComponentProps<typeof BaseDrawer.Popup>, VariantProps<typeof drawerSideVariants> {
  showCloseButton?: boolean;
}

function DrawerContent({
  side,
  showCloseButton = true,
  className,
  children,
  ref,
  ...props
}: DrawerContentProps) {
  const allowCopilot = React.useContext(DrawerCopilotContext);
  const resolvedLayer = allowCopilot ? "z-sticky" : "z-modal";
  const effectiveSide = side ?? "right";

  return (
    <BaseDrawer.Portal>
      <DrawerBackdrop allowCopilot={allowCopilot} />
      <BaseDrawer.Viewport
        className={cn(
          "fixed inset-y-0 left-0 right-0 overflow-hidden transition-[right] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)]",
          allowCopilot && "right-[var(--ai-sidebar-width,0px)]",
          resolvedLayer,
        )}
      >
        <BaseDrawer.Popup
          ref={ref}
          className={cn(
            drawerSideVariants({ side, className }),
            allowCopilot && "z-sticky",
            allowCopilot &&
              (effectiveSide === "right" ||
                effectiveSide === "top" ||
                effectiveSide === "bottom") &&
              "right-[var(--ai-sidebar-width,0px)] w-[min(100%,calc(100%-var(--ai-sidebar-width,0px)))]",
          )}
          {...props}
        >
          {children}
          {showCloseButton && (
            <BaseDrawer.Close className="absolute right-4 top-4 rounded-full p-2 text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only font-medium">Đóng</span>
            </BaseDrawer.Close>
          )}
        </BaseDrawer.Popup>
      </BaseDrawer.Viewport>
    </BaseDrawer.Portal>
  );
}

function DrawerHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col space-y-1.5 text-left sm:text-left pb-4 border-b border-outline-variant",
        className,
      )}
      {...props}
    />
  );
}

function DrawerTitle({ className, ref, ...props }: React.ComponentProps<typeof BaseDrawer.Title>) {
  return (
    <BaseDrawer.Title
      ref={ref}
      className={cn("text-lg font-semibold text-on-surface leading-none tracking-tight", className)}
      {...props}
    />
  );
}

function DrawerDescription({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseDrawer.Description>) {
  return (
    <BaseDrawer.Description
      ref={ref}
      className={cn("text-sm text-on-surface-variant", className)}
      {...props}
    />
  );
}

function DrawerFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2 pt-4 mt-auto border-t border-outline-variant",
        className,
      )}
      {...props}
    />
  );
}
