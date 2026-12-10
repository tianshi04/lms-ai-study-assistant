import * as React from "react";
import { OTPField as BaseOTPField } from "@base-ui/react/otp-field";
import { cn } from "@/lib/utils";

export interface OTPFieldProps extends React.ComponentProps<typeof BaseOTPField.Root> {
  label?: string;
  error?: string;
  helperText?: string;
  autoFocusFirst?: boolean;
}

function OTPFieldComponent({
  label,
  error,
  helperText,
  length = 6,
  autoFocusFirst = false,
  className,
  ref,
  ...props
}: OTPFieldProps) {
  const midpoint = length === 6 ? 3 : -1;
  const firstSlotRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (autoFocusFirst) {
      firstSlotRef.current?.focus();
    }
  }, [autoFocusFirst]);

  return (
    <div className="space-y-2.5">
      {label && (
        <label className="block text-sm font-semibold text-foreground leading-none select-none">
          {label}
        </label>
      )}
      <BaseOTPField.Root
        ref={ref}
        length={length}
        validationType="numeric"
        inputMode="numeric"
        autoComplete="one-time-code"
        className={cn("flex items-center justify-between gap-1.5 sm:gap-2", className)}
        {...props}
      >
        {Array.from({ length }, (_, index) => (
          <React.Fragment key={index}>
            {index === midpoint && (
              <span
                aria-hidden="true"
                className="text-muted-foreground/50 font-semibold text-base select-none px-0.5"
              >
                –
              </span>
            )}
            <BaseOTPField.Input
              ref={index === 0 ? firstSlotRef : undefined}
              aria-label={`Chữ số OTP thứ ${index + 1}`}
              className={cn(
                "h-12 sm:h-14 w-full min-w-0 flex-1 rounded-2xl border bg-muted/35 text-center font-mono text-xl sm:text-2xl font-bold tabular-nums text-foreground shadow-xs transition-[background-color,border-color,box-shadow,transform,translate] duration-150",
                "border-border hover:border-primary/40",
                "data-[filled]:border-primary/60 data-[filled]:bg-primary/10 data-[filled]:text-foreground",
                "focus:border-primary focus:bg-background focus:outline-none focus:ring-4 focus:ring-primary/20 focus:-translate-y-0.5",
                "disabled:cursor-not-allowed disabled:opacity-50",
                error &&
                  "border-destructive/70 bg-destructive/5 focus:border-destructive focus:ring-destructive/20",
              )}
            />
          </React.Fragment>
        ))}
      </BaseOTPField.Root>
      {error && <p className="text-xs text-destructive font-medium">{error}</p>}
      {helperText && !error && (
        <p className="text-xs text-muted-foreground leading-relaxed">{helperText}</p>
      )}
    </div>
  );
}

export const OTPField = Object.assign(OTPFieldComponent, {
  Root: BaseOTPField.Root,
  Input: BaseOTPField.Input,
});
