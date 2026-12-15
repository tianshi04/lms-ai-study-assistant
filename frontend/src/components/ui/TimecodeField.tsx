"use client";

import * as React from "react";
import { NumberField as BaseNumberField } from "@base-ui/react/number-field";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export function formatTimecode(totalSeconds: number, forceHours = false): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (forceHours || hours > 0) {
    return `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  }

  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

export function parseTimecodeToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.includes(":")) {
    const parts = trimmed.split(":");
    if (parts.length !== 2 && parts.length !== 3) return null;
    if (parts.some((p) => !/^\d+$/.test(p))) return null;

    if (parts.length === 2) {
      const minutes = Number(parts[0]);
      const seconds = Number(parts[1]);
      if (seconds >= 60) return null;
      return minutes * 60 + seconds;
    }

    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const seconds = Number(parts[2]);
    if (minutes >= 60 || seconds >= 60) return null;
    return hours * 3600 + minutes * 60 + seconds;
  }

  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }

  return null;
}

type SegmentKey = "hours" | "minutes" | "seconds";

export interface TimecodeFieldProps {
  /** Total timestamp value in whole seconds (>= 0). */
  value: number;
  /** Called with the updated total seconds whenever any segment changes. */
  onChange: (seconds: number) => void;
  /** Optional upper bound in seconds (e.g. video duration). */
  maxSeconds?: number;
  /** Force hh:mm:ss format even when value and maxSeconds are under 1 hour. */
  showHours?: boolean;
  /** Optional visible label rendered above the field. */
  label?: string;
  /** Optional custom class for the label element. */
  labelClassName?: string;
  /** Optional accessible group label when no visible label is provided. */
  ariaLabel?: string;
  /** Optional id for the group container. */
  id?: string;
  /** Optional validation error message. */
  error?: string;
  /** Optional helper text shown below the field. */
  helperText?: string;
  /** Disable all segments and steppers. */
  disabled?: boolean;
  /** Additional classes for the outer wrapper. */
  className?: string;
}

const SEGMENT_FORMAT: Intl.NumberFormatOptions = {
  minimumIntegerDigits: 2,
  maximumFractionDigits: 0,
  useGrouping: false,
};

export function TimecodeField({
  value,
  onChange,
  maxSeconds,
  showHours = false,
  label,
  labelClassName,
  ariaLabel,
  id,
  error,
  helperText,
  disabled = false,
  className,
}: TimecodeFieldProps) {
  const generatedId = React.useId();
  const groupId = id ?? generatedId;
  const descriptionId = `${groupId}-desc`;
  const errorId = `${groupId}-error`;

  const hoursRef = React.useRef<HTMLInputElement>(null);
  const minutesRef = React.useRef<HTMLInputElement>(null);
  const secondsRef = React.useRef<HTMLInputElement>(null);

  const safeMax =
    typeof maxSeconds === "number" && Number.isFinite(maxSeconds) && maxSeconds >= 0
      ? Math.floor(maxSeconds)
      : undefined;

  const clampSeconds = React.useCallback(
    (next: number): number => {
      const floored = Math.max(0, Math.floor(Number.isFinite(next) ? next : 0));
      return safeMax !== undefined ? Math.min(safeMax, floored) : floored;
    },
    [safeMax],
  );

  const safeValue = clampSeconds(value);
  const hasHours = showHours || safeValue >= 3600 || (safeMax !== undefined && safeMax >= 3600);

  const hours = hasHours ? Math.floor(safeValue / 3600) : 0;
  const minutes = hasHours ? Math.floor((safeValue % 3600) / 60) : Math.floor(safeValue / 60);
  const seconds = safeValue % 60;

  const maxHours = safeMax !== undefined ? Math.floor(safeMax / 3600) : 99;
  const maxMinutes = hasHours ? 59 : safeMax !== undefined ? Math.floor(safeMax / 60) : 999;

  const commitParts = React.useCallback(
    (nextHours: number, nextMinutes: number, nextSeconds: number) => {
      const total = nextHours * 3600 + nextMinutes * 60 + nextSeconds;
      onChange(clampSeconds(total));
    },
    [clampSeconds, onChange],
  );

  const focusSegment = React.useCallback((segment: SegmentKey) => {
    const target =
      segment === "hours"
        ? hoursRef.current
        : segment === "minutes"
          ? minutesRef.current
          : secondsRef.current;
    if (target) {
      target.focus();
      target.select();
    }
  }, []);

  const handlePaste = React.useCallback(
    (e: React.ClipboardEvent<HTMLInputElement>) => {
      const text = e.clipboardData.getData("text").trim();
      if (!text.includes(":")) return;
      const parsed = parseTimecodeToSeconds(text);
      if (parsed !== null) {
        e.preventDefault();
        onChange(clampSeconds(parsed));
      }
    },
    [clampSeconds, onChange],
  );

  const isSelectionAtStart = (el: HTMLInputElement) =>
    el.selectionStart === 0 && (el.selectionEnd === 0 || el.selectionEnd === el.value.length);

  const isSelectionAtEnd = (el: HTMLInputElement) =>
    el.selectionEnd === el.value.length &&
    (el.selectionStart === el.value.length || el.selectionStart === 0);

  const handleHoursKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === ":" || (e.key === "ArrowRight" && isSelectionAtEnd(e.currentTarget))) {
      e.preventDefault();
      focusSegment("minutes");
    }
  };

  const handleMinutesKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === ":" || (e.key === "ArrowRight" && isSelectionAtEnd(e.currentTarget))) {
      e.preventDefault();
      focusSegment("seconds");
      return;
    }
    if (hasHours && e.key === "ArrowLeft" && isSelectionAtStart(e.currentTarget)) {
      e.preventDefault();
      focusSegment("hours");
      return;
    }
    if (hasHours && e.key === "ArrowUp" && minutes === 59) {
      e.preventDefault();
      onChange(clampSeconds(safeValue + 60));
      return;
    }
    if (hasHours && e.key === "ArrowDown" && minutes === 0 && hours > 0) {
      e.preventDefault();
      onChange(clampSeconds(safeValue - 60));
    }
  };

  const handleSecondsKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowLeft" && isSelectionAtStart(e.currentTarget)) {
      e.preventDefault();
      focusSegment("minutes");
      return;
    }
    if (e.key === "ArrowUp" && seconds === 59) {
      e.preventDefault();
      onChange(clampSeconds(safeValue + 1));
      return;
    }
    if (e.key === "ArrowDown" && seconds === 0 && safeValue > 0) {
      e.preventDefault();
      onChange(clampSeconds(safeValue - 1));
    }
  };

  const segmentInputClassName =
    "w-7 text-center text-base sm:text-sm font-semibold font-mono tabular-nums text-foreground bg-transparent rounded-md py-0.5 outline-none transition-colors focus:bg-primary/15 focus:text-primary selection:bg-primary/20 disabled:cursor-not-allowed";

  const describedBy = error ? errorId : helperText ? descriptionId : undefined;

  return (
    <fieldset
      id={groupId}
      disabled={disabled}
      className={cn("w-full min-w-0 border-0 p-0 m-0", className)}
    >
      <legend
        className={cn(
          label ? "block text-xs font-medium text-muted-foreground mb-1 select-none" : "sr-only",
          labelClassName,
        )}
      >
        {label ?? ariaLabel ?? "Mốc thời gian"}
      </legend>

      <div
        className={cn(
          "flex items-center gap-1.5 w-full min-h-10.5 px-3 py-1 bg-background border border-input rounded-xl transition-colors duration-[var(--duration-fast)] ease-m3-emphasized",
          "hover:border-outline/70 focus-within:ring-2 focus-within:ring-primary/40 focus-within:border-primary",
          error &&
            "border-destructive focus-within:ring-destructive/50 focus-within:border-destructive",
          disabled && "opacity-50 cursor-not-allowed",
        )}
      >
        <Clock className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />

        <div className="flex items-center">
          {hasHours && (
            <>
              <BaseNumberField.Root
                value={hours}
                min={0}
                max={maxHours}
                step={1}
                format={SEGMENT_FORMAT}
                disabled={disabled}
                onValueChange={(val) => {
                  if (val !== null) {
                    const nextHours = Math.max(0, Math.floor(val));
                    const willUnmountHours =
                      !showHours && nextHours === 0 && (safeMax === undefined || safeMax < 3600);
                    commitParts(nextHours, minutes, seconds);
                    if (willUnmountHours) {
                      requestAnimationFrame(() => focusSegment("minutes"));
                    }
                  }
                }}
              >
                <BaseNumberField.Input
                  ref={hoursRef}
                  inputMode="numeric"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-label="Giờ"
                  aria-describedby={describedBy}
                  aria-invalid={error ? true : undefined}
                  title="Giờ"
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={handleHoursKeyDown}
                  onPaste={handlePaste}
                  className={segmentInputClassName}
                />
              </BaseNumberField.Root>
              <span
                aria-hidden="true"
                className="text-sm font-semibold font-mono text-muted-foreground select-none px-0.5"
              >
                :
              </span>
            </>
          )}

          <BaseNumberField.Root
            value={minutes}
            min={0}
            max={maxMinutes}
            step={1}
            format={SEGMENT_FORMAT}
            disabled={disabled}
            onValueChange={(val) => {
              if (val !== null) {
                commitParts(hours, Math.max(0, Math.floor(val)), seconds);
              }
            }}
          >
            <BaseNumberField.Input
              ref={minutesRef}
              inputMode="numeric"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Phút"
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              title="Phút"
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={handleMinutesKeyDown}
              onPaste={handlePaste}
              className={segmentInputClassName}
            />
          </BaseNumberField.Root>

          <span
            aria-hidden="true"
            className="text-sm font-semibold font-mono text-muted-foreground select-none px-0.5"
          >
            :
          </span>

          <BaseNumberField.Root
            value={seconds}
            min={0}
            max={59}
            step={1}
            format={SEGMENT_FORMAT}
            disabled={disabled}
            onValueChange={(val) => {
              if (val !== null) {
                commitParts(hours, minutes, Math.max(0, Math.min(59, Math.floor(val))));
              }
            }}
          >
            <BaseNumberField.Input
              ref={secondsRef}
              inputMode="numeric"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Giây"
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              title="Giây"
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={handleSecondsKeyDown}
              onPaste={handlePaste}
              className={segmentInputClassName}
            />
          </BaseNumberField.Root>
        </div>
      </div>

      {error && (
        <p id={errorId} className="mt-1 text-xs text-destructive font-medium">
          {error}
        </p>
      )}
      {helperText && !error && (
        <p id={descriptionId} className="mt-1 text-xs text-muted-foreground">
          {helperText}
        </p>
      )}
    </fieldset>
  );
}
