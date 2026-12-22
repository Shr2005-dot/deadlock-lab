"use client";

import * as React from "react";
import { cn } from "../../lib/utils";

interface SliderProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> {
  value: number[];
  onValueChange: (value: number[]) => void;
  min?: number;
  max?: number;
  step?: number;
}

const Slider = React.forwardRef<HTMLDivElement, SliderProps>(
  ({ className, value, onValueChange, min = 0, max = 100, step = 1, ...props }, ref) => {
    const [localValue, setLocalValue] = React.useState(value[0]);

    React.useEffect(() => {
      setLocalValue(value[0]);
    }, [value]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const newValue = Number(e.target.value);
      setLocalValue(newValue);
      onValueChange([newValue]);
    };

    const percentage = ((localValue - min) / (max - min)) * 100;

    return (
      <div ref={ref} className={cn("relative w-full", className)} {...props}>
        <div className="relative h-2">
          <div
            className="absolute inset-0 bg-muted rounded-full"
          />
          <div
            className="absolute left-0 top-0 h-full bg-primary rounded-full transition-all duration-100"
            style={{ width: `${percentage}%` }}
          />
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={localValue}
            onChange={handleChange}
            className="absolute inset-0 w-full h-full appearance-none bg-transparent cursor-pointer"
            aria-label="Slider"
          />
        </div>
      </div>
    );
  }
);
Slider.displayName = "Slider";

export { Slider };