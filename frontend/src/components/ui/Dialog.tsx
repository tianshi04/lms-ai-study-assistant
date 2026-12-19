import * as React from "react";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { IconButton } from "@/components/ui/IconButton";

const DialogCopilotContext = React.createContext<boolean>(true);

export interface DialogRootProps extends React.ComponentProps<typeof BaseDialog.Root> {
  /**
   * When true (default), the dialog coexists cleanly with the docked/floating AI Assistant:
   * - Disables Base UI background `inert` so users can interact with the AI sidebar.
   * - Ignores outside-press dismissals originating inside `[data-ai-ignore="true"]` (AI shell).
   * - Constrains backdrop & centering stage to `right: var(--ai-sidebar-width, 0px)` so the AI
   *   sidebar never overlaps or dims behind the modal.
   */
  allowCopilot?: boolean;
}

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

function DialogRoot({
  allowCopilot = true,
  modal,
  onOpenChange,
  children,
  ...props
}: DialogRootProps) {
  const handleOpenChange: React.ComponentProps<typeof BaseDialog.Root>["onOpenChange"] = (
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
    <DialogCopilotContext.Provider value={allowCopilot}>
      <BaseDialog.Root modal={modal ?? !allowCopilot} onOpenChange={handleOpenChange} {...props}>
        {children}
      </BaseDialog.Root>
    </DialogCopilotContext.Provider>
  );
}

function DialogBackdrop({
  className,
  layerClassName,
  allowCopilot: allowCopilotProp,
  style,
  ref,
  ...props
}: React.ComponentProps<typeof BaseDialog.Backdrop> & {
  layerClassName?: string;
  allowCopilot?: boolean;
}) {
  const ctxAllowCopilot = React.useContext(DialogCopilotContext);
  const allowCopilot = allowCopilotProp ?? ctxAllowCopilot;
  const resolvedLayer = layerClassName ?? (allowCopilot ? "z-sticky" : "z-modal");

  return (
    <BaseDialog.Backdrop
      ref={ref}
      style={style}
      className={cn(
        "fixed inset-y-0 left-0 right-0 bg-scrim/40 backdrop-blur-xs transition-[opacity,right] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)]",
        allowCopilot && "lg:right-[var(--ai-sidebar-width,0px)]",
        resolvedLayer,
        className,
      )}
      {...props}
    />
  );
}

export const dialogSizeVariants = cva(
  "bg-surface-container-high text-on-surface rounded-[28px] shadow-2xl w-full min-w-70 max-w-140 p-6 border border-outline-variant/50 will-change-[opacity,scale,translate] transition-[opacity,scale,translate,transform] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:translate-y-1.5 data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.99] data-[ending-style]:translate-y-1 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)] relative outline-none flex flex-col max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain",
  {
    variants: {
      size: {
        sm: "max-w-sm",
        md: "max-w-md", // 448px (Within 280dp - 560dp)
        lg: "max-w-lg", // 512px (Within 280dp - 560dp)
        xl: "max-w-2xl",
        "2xl": "max-w-4xl",
        full: "max-w-none w-full h-dvh rounded-none my-0 border-none p-0 overflow-y-auto overscroll-contain bg-surface-container shadow-none max-h-none",
      },
    },
    defaultVariants: {
      size: "md",
    },
  },
);

export type DialogSize = "sm" | "md" | "lg" | "xl" | "2xl" | "full";

export interface DialogContentProps
  extends React.ComponentProps<typeof BaseDialog.Popup>, VariantProps<typeof dialogSizeVariants> {
  showCloseButton?: boolean;
  /** Override z-index layer utility (defaults to "z-modal") for nested dialogs or dialogs that coexist with the AI sidebar */
  layerClassName?: string;
}

function DialogContent({
  className,
  children,
  size,
  showCloseButton = true,
  layerClassName,
  ref,
  ...props
}: DialogContentProps) {
  const isFullScreen = size === "full";
  const allowCopilot = React.useContext(DialogCopilotContext);
  const resolvedLayer = layerClassName ?? (allowCopilot ? "z-sticky" : "z-modal");

  return (
    <BaseDialog.Portal>
      <DialogBackdrop layerClassName={resolvedLayer} allowCopilot={allowCopilot} />
      <div
        className={cn(
          "fixed inset-y-0 left-0 right-0 flex items-center justify-center overflow-y-auto overscroll-contain transition-[right] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)]",
          allowCopilot && "lg:right-[var(--ai-sidebar-width,0px)]",
          resolvedLayer,
          isFullScreen ? "p-0" : "p-4 sm:p-6",
        )}
      >
        <BaseDialog.Popup
          ref={ref}
          className={cn(dialogSizeVariants({ size, className }))}
          {...props}
        >
          {showCloseButton && !isFullScreen && (
            <BaseDialog.Close
              render={
                <IconButton
                  variant="standard"
                  aria-label="Đóng cửa sổ"
                  className="absolute top-4 right-4 z-10 text-on-surface-variant hover:text-on-surface"
                >
                  <X className="size-5" aria-hidden="true" />
                </IconButton>
              }
            />
          )}
          {children}
        </BaseDialog.Popup>
      </div>
    </BaseDialog.Portal>
  );
}

export interface DialogIconProps extends React.HTMLAttributes<HTMLDivElement> {
  icon?: React.ReactNode;
}

function DialogIcon({ className, icon, children, ...props }: DialogIconProps) {
  return (
    <div
      className={cn(
        "dialog-icon size-12 rounded-full bg-primary/10 text-primary flex items-center justify-center self-center mx-auto mb-4 shrink-0",
        className,
      )}
      {...props}
    >
      {icon || children}
    </div>
  );
}

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col text-left pr-10 [&:has(.dialog-icon)]:text-center [&:has(.dialog-icon)]:pr-0 shrink-0 pb-2",
      className,
    )}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

export interface DialogFullScreenHeaderProps extends Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "title"
> {
  title?: React.ReactNode;
  action?: React.ReactNode;
  onClose?: () => void;
}

function DialogFullScreenHeader({
  className,
  title,
  action,
  onClose,
  children,
  ...props
}: DialogFullScreenHeaderProps) {
  return (
    <div
      className={cn(
        "h-16 px-6 border-b border-outline-variant/50 bg-surface-container flex items-center justify-between sticky top-0 z-10 shrink-0",
        className,
      )}
      {...props}
    >
      <div className="flex items-center gap-4">
        {onClose ? (
          <IconButton
            variant="standard"
            aria-label="Đóng"
            onClick={onClose}
            className="text-on-surface"
          >
            <X className="size-5" aria-hidden="true" />
          </IconButton>
        ) : (
          <BaseDialog.Close
            render={
              <IconButton variant="standard" aria-label="Đóng" className="text-on-surface">
                <X className="size-5" aria-hidden="true" />
              </IconButton>
            }
          />
        )}
        {title && (
          <span className="text-xl font-semibold text-on-surface tracking-tight">{title}</span>
        )}
      </div>
      {action && <div>{action}</div>}
      {children}
    </div>
  );
}
DialogFullScreenHeader.displayName = "DialogFullScreenHeader";

function DialogDivider({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("border-b border-outline-variant/50 h-px my-4 -mx-6 shrink-0", className)}
      {...props}
    />
  );
}
DialogDivider.displayName = "DialogDivider";

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end pt-6 gap-2 sm:gap-2 shrink-0 mt-auto",
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

function DialogTitle({ className, ref, ...props }: React.ComponentProps<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      ref={ref}
      className={cn(
        "text-2xl font-semibold text-on-surface leading-tight tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseDialog.Description>) {
  return (
    <BaseDialog.Description
      ref={ref}
      className={cn("text-sm text-on-surface-variant mt-4 leading-relaxed", className)}
      {...props}
    />
  );
}

// Single clean compound component export: Dialog
export const Dialog = Object.assign(DialogRoot, {
  Root: DialogRoot,
  Trigger: BaseDialog.Trigger,
  Portal: BaseDialog.Portal,
  Backdrop: DialogBackdrop,
  Popup: DialogContent,
  Content: DialogContent,
  Header: DialogHeader,
  FullScreenHeader: DialogFullScreenHeader,
  Icon: DialogIcon,
  Divider: DialogDivider,
  Footer: DialogFooter,
  Title: DialogTitle,
  Description: DialogDescription,
  Close: BaseDialog.Close,
});
