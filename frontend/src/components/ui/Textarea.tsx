import * as React from "react";
import { Field as BaseField } from "@base-ui/react/field";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

import { Field } from "./Field";

export const textareaVariants = cva(
  "w-full px-4 py-2.5 text-base sm:text-sm text-foreground placeholder:text-muted-foreground transition-colors duration-[200ms] ease-m3-emphasized disabled:opacity-50 disabled:cursor-not-allowed min-h-20 resize-none overflow-y-auto data-[invalid]:border-destructive data-[invalid]:focus-visible:ring-destructive/50 data-[invalid]:focus-visible:border-destructive outline-none focus:outline-none",
  {
    variants: {
      variant: {
        outlined:
          "bg-background border border-input rounded-xl focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:border-primary",
        filled:
          "bg-surface-container-highest border-b-2 border-input rounded-t-xl rounded-b-none focus-visible:ring-0 focus-visible:border-primary",
        ghost:
          "block bg-transparent border-none shadow-none min-h-6 px-1.5 py-1 resize-none overflow-y-auto leading-5 focus-visible:ring-0",
      },
    },
    defaultVariants: {
      variant: "outlined",
    },
  },
);

export interface TextareaProps
  extends React.ComponentProps<"textarea">, VariantProps<typeof textareaVariants> {
  label?: string;
  error?: string;
  helperText?: string;
  containerClassName?: string;
}

export function Textarea({
  label,
  error,
  helperText,
  variant,
  className = "",
  containerClassName,
  id,
  ref,
  ...props
}: TextareaProps) {
  return (
    <Field.Root invalid={!!error} className={cn("w-full space-y-1.5", containerClassName)}>
      {label && <Field.Label>{label}</Field.Label>}
      <BaseField.Control
        ref={ref}
        id={id}
        render={(controlProps) => (
          <textarea
            spellCheck={props.spellCheck ?? false}
            {...controlProps}
            {...props}
            id={id || controlProps.id}
            className={cn(textareaVariants({ variant, className }))}
          />
        )}
      />
      {error && <Field.Error>{error}</Field.Error>}
      {helperText && !error && <Field.Description>{helperText}</Field.Description>}
    </Field.Root>
  );
}
