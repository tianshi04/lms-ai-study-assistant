"use client";

import * as React from "react";
import { AlertDialog as BaseAlertDialog } from "@base-ui/react/alert-dialog";
import { cn } from "@/lib/utils";

function AlertDialogBackdrop({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseAlertDialog.Backdrop>) {
  return (
    <BaseAlertDialog.Backdrop
      ref={ref}
      className={cn(
        "fixed inset-0 z-modal bg-scrim/50 backdrop-blur-xs transition-opacity duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)]",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogContent({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof BaseAlertDialog.Popup>) {
  return (
    <BaseAlertDialog.Portal>
      <AlertDialogBackdrop />
      <div className="fixed inset-0 z-modal flex items-center justify-center p-4 sm:p-6 overflow-y-auto overscroll-contain">
        <BaseAlertDialog.Popup
          ref={ref}
          className={cn(
            "bg-surface-container-high text-on-surface rounded-[28px] shadow-2xl w-full max-w-md p-6 border border-outline-variant/60 will-change-[opacity,scale,translate] transition-[opacity,scale,translate,transform] duration-[var(--duration-normal)] ease-[var(--ease-out-expo)] data-[starting-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:translate-y-1.5 data-[ending-style]:opacity-0 data-[ending-style]:scale-[0.99] data-[ending-style]:translate-y-1 data-[ending-style]:duration-[var(--duration-fast)] data-[ending-style]:ease-[var(--ease-default)] outline-none flex flex-col max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain",
            className,
          )}
          {...props}
        >
          {children}
        </BaseAlertDialog.Popup>
      </div>
    </BaseAlertDialog.Portal>
  );
}

function AlertDialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col space-y-2 text-left", className)} {...props} />;
}

function AlertDialogTitle({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseAlertDialog.Title>) {
  return (
    <BaseAlertDialog.Title
      ref={ref}
      className={cn("text-xl font-bold text-on-surface leading-tight tracking-tight", className)}
      {...props}
    />
  );
}

function AlertDialogDescription({
  className,
  ref,
  ...props
}: React.ComponentProps<typeof BaseAlertDialog.Description>) {
  return (
    <BaseAlertDialog.Description
      ref={ref}
      className={cn("text-sm text-on-surface-variant leading-relaxed", className)}
      {...props}
    />
  );
}

function AlertDialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-6 mt-auto",
        className,
      )}
      {...props}
    />
  );
}

export const AlertDialog = Object.assign(BaseAlertDialog.Root, {
  Root: BaseAlertDialog.Root,
  Trigger: BaseAlertDialog.Trigger,
  Portal: BaseAlertDialog.Portal,
  Backdrop: AlertDialogBackdrop,
  Content: AlertDialogContent,
  Popup: AlertDialogContent,
  Header: AlertDialogHeader,
  Title: AlertDialogTitle,
  Description: AlertDialogDescription,
  Footer: AlertDialogFooter,
  Close: BaseAlertDialog.Close,
});
