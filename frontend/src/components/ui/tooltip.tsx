"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/utils";

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  delayDuration?: number;
  className?: string;
  wrapperClassName?: string;
}

const Tooltip = ({
  content,
  children,
  side = "top",
  delayDuration = 120,
  className,
  wrapperClassName,
}: TooltipProps) => {
  const [isVisible, setIsVisible] = React.useState(false);
  const [coords, setCoords] = React.useState<{ top: number; left: number } | null>(null);
  const triggerRef = React.useRef<HTMLSpanElement | null>(null);
  const timeoutRef = React.useRef<ReturnType<typeof setTimeout>>();

  const updatePosition = React.useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const gap = 8;
    const maxW = 280;
    let top = rect.top - gap;
    let left = rect.left + rect.width / 2;

    if (side === "bottom") {
      top = rect.bottom + gap;
    } else if (side === "right") {
      top = rect.top + rect.height / 2;
      left = Math.min(window.innerWidth - maxW - 12, rect.right + gap);
    } else if (side === "left") {
      top = rect.top + rect.height / 2;
      left = Math.max(12, rect.left - gap);
    }

    if (side === "top" || side === "bottom") {
      left = Math.max(maxW / 2 + 12, Math.min(window.innerWidth - maxW / 2 - 12, left));
    }

    setCoords({ top, left });
  }, [side]);

  const show = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      updatePosition();
      setIsVisible(true);
    }, delayDuration);
  };

  const hide = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setIsVisible(false);
  };

  React.useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  React.useEffect(() => {
    if (!isVisible) return;
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [isVisible, updatePosition]);

  const transformClass =
    side === "top"
      ? "-translate-x-1/2 -translate-y-full"
      : side === "bottom"
      ? "-translate-x-1/2"
      : side === "left"
      ? "-translate-x-full -translate-y-1/2"
      : "-translate-y-1/2";

  const tooltipNode =
    isVisible && coords ? (
      <div
        role="tooltip"
        style={{ top: coords.top, left: coords.left }}
        className={cn(
          "fixed z-[100] w-[272px] px-3 py-2 text-xs font-normal leading-relaxed text-slate-800 bg-white border border-slate-200 rounded-lg shadow-xl pointer-events-none",
          transformClass,
          className
        )}
      >
        {content}
      </div>
    ) : null;

  return (
    <span
      ref={triggerRef}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      className={cn("inline-flex items-center max-w-full", wrapperClassName)}
    >
      {children}
      {tooltipNode &&
        (typeof document !== "undefined" ? createPortal(tooltipNode, document.body) : tooltipNode)}
    </span>
  );
};

/** Structured tooltip showing both Simulation and Event Log impact for workload fields. */
export function FieldRoleContent({
  title,
  simulation,
  eventLog,
}: {
  title: string;
  simulation: string;
  eventLog: string;
}) {
  return (
    <div className="space-y-1.5 text-left">
      <div className="font-semibold text-slate-900 text-[11.5px] border-b border-slate-100 pb-1">
        {title}
      </div>
      <div className="text-[11px] leading-snug text-slate-600">
        <span className="font-semibold text-primary">Simulation: </span>
        {simulation}
      </div>
      <div className="text-[11px] leading-snug text-slate-600">
        <span className="font-semibold text-emerald-700">Event Log: </span>
        {eventLog}
      </div>
    </div>
  );
}

export { Tooltip };
