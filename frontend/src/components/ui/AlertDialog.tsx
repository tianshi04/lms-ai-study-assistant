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
        "fixed inset-0 z-modal bg-scrim/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-m3-medium-1 ease-m3-decelerate data-[state=closed]:animate-out data-[state=closed]:fade-out",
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
      <div className="fixed inset-0 z-modal flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
        <BaseAlertDialog.Popup
          ref={ref}
          className={cn(
            "bg-surface-container-high text-on-surface rounded-[28px] shadow-2xl w-full max-w-md p-6 border border-outline-variant/60 animate-in fade-in zoom-in-95 duration-m3-medium-2 ease-m3-decelerate data-[state=closed]:animate-out data-[state=closed]:zoom-out-95 data-[state=closed]:fade-out outline-none flex flex-col",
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
