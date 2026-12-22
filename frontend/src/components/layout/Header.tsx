"use client";

import * as React from "react";
import { cn } from "../../lib/utils";
import { LayoutDashboard, GitCompare, SlidersHorizontal, BookOpen } from "lucide-react";
import { useSimStore } from "../../store/simStore";

const NAV_ITEMS = [
  { id: "simulator", label: "Simulator", icon: LayoutDashboard },
  { id: "compare", label: "Compare", icon: GitCompare },
  { id: "parameters", label: "Parameters", icon: SlidersHorizontal },
  { id: "learn", label: "Learn", icon: BookOpen },
] as const;

const ALGO_LABELS: Record<string, string> = {
  wait_die: "Wait-Die",
  wound_wait: "Wound-Wait",
  no_wait: "No-Wait",
  conservative_2pl: "Conservative 2PL",
  hierarchical: "Hierarchical",
  havenders: "HaVenders",
  timeout_based: "Timeout-Based",
  randomized_backoff: "Randomized Backoff",
  resource_preemption: "Resource Preemption",
};

/** Custom RAG Cycle-Breaker emblem representing a Process node, Resource node, and broken circular wait. */
function DeadlockLabLogo() {
  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-600 shadow-sm ring-1 ring-blue-900/15">
      <svg
        viewBox="0 0 32 32"
        className="h-6 w-6"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Wait & Hold opposing directional arcs forming a cycle */}
        <path
          d="M11.5 9.5C16.5 6.5 22.5 8.5 23.5 14"
          stroke="rgba(255,255,255,0.88)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M21 12.5L23.7 14.5L24.8 11.4"
          stroke="rgba(255,255,255,0.92)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20.5 22.5C15.5 25.5 9.5 23.5 8.5 18"
          stroke="rgba(191,219,254,0.92)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="2.5 2.5"
        />
        <path
          d="M11 19.5L8.3 17.5L7.2 20.6"
          stroke="rgba(191,219,254,0.95)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Process node (circle) */}
        <circle cx="9.5" cy="11" r="3.4" fill="#ffffff" />
        {/* Resource node (square) */}
        <rect x="19.3" y="17.8" width="6.4" height="6.4" rx="1.6" fill="#93c5fd" stroke="#ffffff" strokeWidth="1.3" />

        {/* Prevention cycle-breaker slash */}
        <path
          d="M13.5 19L18.5 13"
          stroke="#fde047"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function Header() {
  const { view, setView, selectedAlgorithm, processes, resources } = useSimStore();

  return (
    <header className="sticky top-0 z-30 h-14 border-b bg-gradient-to-r from-card via-card to-slate-50/90 backdrop-blur supports-[backdrop-filter]:bg-card/85 px-4 lg:px-5 flex items-center justify-between gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      {/* Brand Lockup */}
      <div className="flex items-center gap-3.5">
        <DeadlockLabLogo />
        <div className="flex items-center gap-3">
          <div className="leading-none">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              Deadlock<span className="text-primary">Lab</span>
            </span>
            <p className="hidden sm:block text-[11px] font-medium text-muted-foreground tracking-wide mt-0.5">
              OS Kernel &amp; Resource Allocation Workbench
            </p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav
        className="flex items-center gap-1 rounded-xl bg-muted/80 p-1 border shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]"
        aria-label="Primary navigation"
      >
        {NAV_ITEMS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-all",
                active
                  ? "bg-card text-foreground shadow-sm border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <item.icon className={cn("h-4 w-4", active && "text-primary")} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active configuration summary */}
      <div className="hidden md:flex items-center gap-2 text-xs">
        <span className="px-2.5 py-1 rounded-md bg-primary/10 text-primary font-medium border border-primary/20">
          {ALGO_LABELS[selectedAlgorithm] ?? selectedAlgorithm}
        </span>
        <span className="px-2.5 py-1 rounded-md bg-muted text-muted-foreground font-mono border tabular-nums">
          {processes.length}P · {resources.length}R
        </span>
      </div>
    </header>
  );
}
