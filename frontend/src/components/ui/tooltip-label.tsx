"use client";

import * as React from "react";
import { cn } from "../../lib/utils";
import { Info } from "lucide-react";
import { Tooltip } from "./tooltip";

interface TooltipLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  /** Tooltip content to show on hover */
  description?: string;
  /** Side the tooltip appears on */
  side?: "top" | "right" | "bottom" | "left";
  /** Whether to show the info icon next to the label */
  showIcon?: boolean;
}

export function TooltipLabel({
  description,
  side = "top",
  showIcon = true,
  className,
  children,
  ...props
}: TooltipLabelProps) {
  const hasDescription = Boolean(description);

  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      {hasDescription && showIcon && (
        <Tooltip content={description} side={side}>
          <Info
            className="h-3.5 w-3.5 text-muted-foreground hover:text-primary cursor-help shrink-0"
            aria-label="More info"
          />
        </Tooltip>
      )}
      <label className={cn("text-xs font-semibold uppercase tracking-wider text-muted-foreground")} {...props}>
        {children}
      </label>
    </div>
  );
}