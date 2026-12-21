import * as React from "react";
import { cn } from "@/lib/utils";

interface TableProps extends React.ComponentProps<"table"> {
  borderless?: boolean;
  wrapperClassName?: string;
}

function TableComponent({
  className,
  borderless = false,
  wrapperClassName,
  ref,
  ...props
}: TableProps) {
  return (
    <div
      className={cn(
        "relative w-full overflow-auto overscroll-x-contain",
        !borderless && "rounded-lg border border-outline-variant",
        wrapperClassName,
      )}
    >
      <table
        ref={ref}
        className={cn("w-full caption-bottom text-sm border-collapse text-foreground", className)}
        {...props}
      />
    </div>
  );
}

export const Table = Object.assign(TableComponent, {
  Header: TableHeader,
  Body: TableBody,
  Footer: TableFooter,
  Row: TableRow,
  Head: TableHead,
  Cell: TableCell,
  Caption: TableCaption,
});

function TableHeader({ className, ref, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      ref={ref}
      className={cn(
        "bg-surface-container-low border-b border-outline-variant text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TableBody({ className, ref, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      ref={ref}
      className={cn("[&_tr:last-child]:border-0 divide-y divide-outline-variant", className)}
      {...props}
    />
  );
}

function TableFooter({ className, ref, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      ref={ref}
      className={cn(
        "border-t border-outline-variant bg-surface-container-low font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TableRow({ className, ref, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      ref={ref}
      className={cn(
        "group border-b border-outline-variant transition-colors hover:bg-surface-container-highest/50 data-[state=selected]:bg-surface-container-highest",
        className,
      )}
      {...props}
    />
  );
}

interface TableHeadProps extends React.ComponentProps<"th"> {
  sticky?: "left";
}

function TableHead({ className, sticky, ref, ...props }: TableHeadProps) {
  return (
    <th
      ref={ref}
      className={cn(
        "h-10 px-4 py-3 text-left align-middle font-semibold text-muted-foreground whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        sticky === "left" &&
          "sticky left-0 z-20 bg-surface-container-low border-r border-outline-variant shadow-sm",
        className,
      )}
      {...props}
    />
  );
}

interface TableCellProps extends React.ComponentProps<"td"> {
  sticky?: "left";
}

function TableCell({ className, sticky, ref, ...props }: TableCellProps) {
  return (
    <td
      ref={ref}
      className={cn(
        "px-4 py-3 align-middle text-foreground [&:has([role=checkbox])]:pr-0",
        sticky === "left" &&
          "sticky left-0 z-10 bg-card group-hover:bg-surface-container-highest/50 border-r border-outline-variant shadow-sm transition-colors",
        className,
      )}
      {...props}
    />
  );
}

function TableCaption({ className, ref, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption ref={ref} className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
  );
}
