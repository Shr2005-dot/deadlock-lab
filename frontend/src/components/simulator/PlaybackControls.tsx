"use client";

import * as React from "react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Slider } from "../ui/slider";
import {
  Play,
  Pause,
  StepBack,
  StepForward,
  RotateCcw,
  SkipForward,
  Download,
  FileText,
  Filter,
} from "lucide-react";
import { useSimStore } from "../../store/simStore";
import { logsToCsv, downloadTextFile, printReport } from "../../lib/export";
import { type EventType, type LogEntry } from "../../api/client";
import { toast } from "sonner";

interface PlaybackControlsProps {
  className?: string;
  onPlay?: () => void;
}

export function PlaybackControls({ className, onPlay }: PlaybackControlsProps) {
  const {
    currentTick,
    result,
    isPlaying,
    isStreaming,
    speed,
    play,
    pause,
    stepForward,
    stepBackward,
    resetPlayback,
    setSpeed,
    setCurrentTick,
    maxTicks,
  } = useSimStore();

  const totalTicks = result?.total_ticks ?? maxTicks;
  const hasResult = Boolean(result);
  const progress = totalTicks > 0 ? Math.min(100, (currentTick / totalTicks) * 100) : 0;
  const atEnd = hasResult && currentTick >= totalTicks;
  const canStepForward = hasResult && currentTick < totalTicks && !isStreaming;
  const canStepBackward = hasResult && currentTick > 0 && !isStreaming;

  const handlePlayClick = () => {
    if (onPlay) {
      onPlay();
      return;
    }
    if (atEnd) {
      setCurrentTick(0);
    }
    play();
  };

  return (
    <div className={cn("space-y-2.5 p-2.5 bg-card border rounded-lg", className)}>
      {/* Transport Row */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-0.5 min-w-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={resetPlayback}
            disabled={!hasResult || isPlaying || isStreaming}
            className="h-7 w-7"
            aria-label="Reset to beginning"
            title="Reset to tick 0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={stepBackward}
            disabled={isPlaying || !canStepBackward}
            className="h-7 w-7"
            aria-label="Step back one tick"
            title="Step back 1 tick"
          >
            <StepBack className="h-3.5 w-3.5" />
          </Button>
          {isPlaying ? (
            <Button
              variant="default"
              size="sm"
              onClick={pause}
              className="h-7 px-2.5 text-xs gap-1"
              aria-label="Pause simulation"
            >
              <Pause className="h-3 w-3" />
              Pause
            </Button>
          ) : (
            <Button
              variant="default"
              size="sm"
              onClick={handlePlayClick}
              disabled={isStreaming}
              className="h-7 px-2.5 text-xs gap-1"
              aria-label={atEnd ? "Replay simulation" : "Play simulation"}
            >
              <Play className="h-3 w-3" />
              {atEnd ? "Replay" : "Play"}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={stepForward}
            disabled={isPlaying || !canStepForward}
            className="h-7 w-7"
            aria-label="Step forward one tick"
            title="Step forward 1 tick"
          >
            <StepForward className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCurrentTick(totalTicks)}
            disabled={!hasResult || isPlaying || isStreaming || currentTick >= totalTicks}
            className="h-7 w-7"
            aria-label="Jump to end"
            title="Jump to final tick"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </Button>
        </div>

        <span className="text-[11px] font-mono font-medium text-foreground bg-muted px-1.5 py-0.5 rounded border shrink-0 tabular-nums">
          {currentTick}/{hasResult ? totalTicks : "—"}
        </span>
      </div>

      {/* Scrubber Bar */}
      <div
        role="slider"
        aria-label="Simulation tick scrubber"
        aria-valuemin={0}
        aria-valuemax={totalTicks}
        aria-valuenow={currentTick}
        tabIndex={0}
        className={cn(
          "relative h-2.5 bg-muted rounded-full overflow-hidden border",
          hasResult && !isStreaming ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
        )}
        onClick={(e) => {
          if (!hasResult || isStreaming || totalTicks <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setCurrentTick(Math.round(ratio * totalTicks));
        }}
      >
        <div
          className="h-full bg-primary transition-all duration-100"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Speed + Jump to Tick */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <span className="text-muted-foreground shrink-0">Spd</span>
          <div className="flex-1 min-w-[44px]">
            <Slider
              value={[speed]}
              onValueChange={([v]) => setSpeed(v)}
              min={0.5}
              max={20}
              step={0.5}
            />
          </div>
          <span className="font-mono text-foreground shrink-0 tabular-nums">{speed.toFixed(1)}x</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <label htmlFor="tick-input" className="text-muted-foreground">
            t:
          </label>
          <input
            id="tick-input"
            type="number"
            value={currentTick}
            disabled={!hasResult || isStreaming}
            onChange={(e) => {
              const val = Math.max(0, Math.min(totalTicks, Number(e.target.value) || 0));
              setCurrentTick(val);
            }}
            min={0}
            max={totalTicks}
            className="w-12 px-1.5 py-0.5 text-[11px] font-mono border rounded bg-background disabled:opacity-50"
          />
        </div>
      </div>
    </div>
  );
}

const EVENT_STYLES: Record<EventType, { badge: string; row: string }> = {
  REQUEST: {
    badge: "bg-sky-100 text-sky-800 border-sky-200",
    row: "border-slate-200 bg-white",
  },
  GRANT: {
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    row: "border-emerald-200/70 bg-emerald-50/40",
  },
  WAIT: {
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    row: "border-amber-200/70 bg-amber-50/40",
  },
  ABORT: {
    badge: "bg-red-100 text-red-800 border-red-200",
    row: "border-red-200/70 bg-red-50/40",
  },
  PREEMPT: {
    badge: "bg-orange-100 text-orange-800 border-orange-200",
    row: "border-orange-200/70 bg-orange-50/40",
  },
  RELEASE: {
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    row: "border-slate-200 bg-slate-50/50",
  },
  RESTART: {
    badge: "bg-purple-100 text-purple-800 border-purple-200",
    row: "border-purple-200/70 bg-purple-50/40",
  },
  FINISH: {
    badge: "bg-indigo-100 text-indigo-800 border-indigo-200",
    row: "border-indigo-200/70 bg-indigo-50/40",
  },
  DEADLOCK: {
    badge: "bg-red-600 text-white border-red-700",
    row: "border-red-400 bg-red-50",
  },
};

interface LogPanelProps {
  className?: string;
}

export function LogPanel({ className }: LogPanelProps) {
  const { result, metrics, currentTick, setCurrentTick, isStreaming, liveLogs } = useSimStore();
  const [hiddenTypes, setHiddenTypes] = React.useState<Set<EventType>>(new Set());
  const [showFilters, setShowFilters] = React.useState(false);

  if (isStreaming && !result && liveLogs.length === 0) {
    return (
      <div className={cn("flex-1 flex flex-col items-center justify-center p-6 text-center bg-muted/30 rounded-lg border border-dashed", className)}>
        <div className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-ping mb-3" />
        <p className="text-sm font-medium text-foreground">Streaming live ticks…</p>
        <p className="text-xs text-muted-foreground mt-1">
          Events will appear here as each tick arrives.
        </p>
      </div>
    );
  }

  if (!result && !isStreaming) {
    return (
      <div className={cn("flex-1 flex flex-col items-center justify-center p-6 text-center bg-muted/30 rounded-lg border border-dashed", className)}>
        <p className="text-sm font-medium text-foreground">No simulation events yet</p>
        <p className="text-xs text-muted-foreground mt-1">
          Click Run Simulation to inspect tick-by-tick events.
        </p>
      </div>
    );
  }

  const isLiveView = isStreaming && !result;
  const logs = isLiveView ? liveLogs : result?.logs ?? [];
  const uniqueTypes = Array.from(new Set(logs.map((l) => l.type))) as EventType[];
  const visibleLogs = logs.filter((l) => !hiddenTypes.has(l.type));
  const activeTick = isLiveView ? (logs[logs.length - 1]?.tick ?? 0) : currentTick;
  const currentTickCount = logs.filter((l) => l.tick === activeTick).length;

  const toggleType = (type: EventType) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  return (
    <div className={cn("flex flex-col flex-1 min-h-0 bg-card border rounded-lg overflow-hidden", className)}>
      {/* Log Header */}
      <div className="flex flex-col gap-1.5 px-2.5 py-2 border-b bg-muted/40">
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span className="text-[11px] font-semibold text-foreground truncate tabular-nums">
            {visibleLogs.length}/{logs.length} events
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {currentTickCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] bg-primary/10 text-primary border border-primary/20 rounded font-mono whitespace-nowrap">
                {currentTickCount} @ t={activeTick}
              </span>
            )}
            {isLiveView && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded-full bg-blue-100 text-blue-700 font-semibold">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 animate-ping" />
                LIVE
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant={showFilters || hiddenTypes.size > 0 ? "secondary" : "ghost"}
            size="sm"
            className="h-6 px-1.5 text-[11px] gap-1"
            onClick={() => setShowFilters((v) => !v)}
          >
            <Filter className="h-3 w-3" />
            Filter{hiddenTypes.size > 0 ? ` (${uniqueTypes.length - hiddenTypes.size})` : ""}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[11px] gap-1"
            onClick={() => downloadTextFile("deadlocklab-logs.csv", logsToCsv(logs))}
            title="Export log as CSV"
          >
            <Download className="h-3 w-3" />
            CSV
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-[11px] gap-1"
            disabled={!result}
            onClick={() => {
              if (!result) return;
              if (!printReport(result, metrics)) {
                toast.error("Popup blocked — allow popups to export PDF");
              }
            }}
            title="Print / Save as PDF"
          >
            <FileText className="h-3 w-3" />
            PDF
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      {showFilters && uniqueTypes.length > 0 && (
        <div className="px-3 py-2 border-b bg-muted/20 flex items-center gap-1.5 flex-wrap">
          {uniqueTypes.map((type) => {
            const active = !hiddenTypes.has(type);
            const style = EVENT_STYLES[type] ?? EVENT_STYLES.RELEASE;
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                className={cn(
                  "px-2 py-0.5 text-[11px] rounded border font-medium transition-opacity",
                  style.badge,
                  !active && "opacity-35 line-through"
                )}
              >
                {type}
              </button>
            );
          })}
          {hiddenTypes.size > 0 && (
            <button
              type="button"
              onClick={() => setHiddenTypes(new Set())}
              className="text-[11px] text-primary hover:underline ml-auto"
            >
              Reset
            </button>
          )}
        </div>
      )}

      {/* Log List (independent scrollbar; click any row to jump to that tick) */}
      <div
        className="event-log-scroll flex-1 min-h-0 overflow-y-scroll overscroll-contain p-2 space-y-1.5"
        tabIndex={0}
        aria-label="Event log entries"
      >
        {visibleLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground">
            No events match the active filter.
          </div>
        ) : (
          visibleLogs.map((log: LogEntry, idx: number) => {
            const style = EVENT_STYLES[log.type] ?? EVENT_STYLES.RELEASE;
            const isCurrent = log.tick === activeTick;
            const isFuture = !isLiveView && log.tick > activeTick;

            return (
              <button
                key={`${log.tick}-${log.type}-${log.process_id}-${idx}`}
                type="button"
                disabled={isLiveView}
                onClick={() => setCurrentTick(log.tick)}
                className={cn(
                  "w-full text-left flex items-start gap-2 px-2.5 py-1.5 rounded-md border text-xs transition-all hover:border-primary/40",
                  style.row,
                  isCurrent && "ring-2 ring-primary/40 border-primary bg-primary/5",
                  isFuture && "opacity-55"
                )}
                title={`Jump to tick ${log.tick}`}
              >
                <span className="font-mono text-[11px] text-muted-foreground w-9 shrink-0 pt-0.5">
                  t={log.tick}
                </span>
                <span
                  className={cn(
                    "px-1.5 py-0.5 text-[10px] rounded border font-semibold shrink-0",
                    style.badge
                  )}
                >
                  {log.type}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {log.process_id && (
                      <span className="font-mono font-semibold text-foreground">
                        {log.process_id}
                      </span>
                    )}
                    {log.resource_id && (
                      <span className="font-mono text-muted-foreground">
                        → {log.resource_id}
                      </span>
                    )}
                  </div>
                  <p className="text-muted-foreground whitespace-normal break-words leading-relaxed mt-0.5">
                    {log.message}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
