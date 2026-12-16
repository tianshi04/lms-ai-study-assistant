import * as React from "react";
import { Slider as BaseSlider } from "@base-ui/react/slider";
import { cn } from "@/lib/utils";

export interface SliderProps extends React.ComponentProps<typeof BaseSlider.Root> {
  label?: string;
  showValue?: boolean;
}

function SliderComponent({ label, showValue = false, className, ref, ...props }: SliderProps) {
  return (
    <BaseSlider.Root
      ref={ref}
      className={cn(
        "relative flex w-full flex-col gap-1.5 touch-none select-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    >
      {(label || showValue) && (
        <div className="flex items-center justify-between text-xs font-medium text-foreground">
          {label && <span>{label}</span>}
          {showValue && <BaseSlider.Value className="text-muted-foreground font-mono" />}
        </div>
      )}
      <BaseSlider.Control className="relative flex w-full items-center py-2">
        <BaseSlider.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted">
          <BaseSlider.Indicator className="absolute h-full bg-primary" />
        </BaseSlider.Track>
        <BaseSlider.Thumb className="block size-4 rounded-full border-2 border-primary bg-background shadow transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:pointer-events-none" />
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

export const Slider = Object.assign(SliderComponent, {
  Root: BaseSlider.Root,
  Control: BaseSlider.Control,
  Track: BaseSlider.Track,
  Indicator: BaseSlider.Indicator,
  Thumb: BaseSlider.Thumb,
  Value: BaseSlider.Value,
});
