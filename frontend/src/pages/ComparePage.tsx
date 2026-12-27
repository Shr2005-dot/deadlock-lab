"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Separator } from "../components/ui/separator";
import { Skeleton } from "../components/ui/skeleton";
import {
  GitCompare,
  ArrowLeft,
  Check,
  Award,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  Play,
  Loader2,
  BarChart3,
  TableProperties,
  Download,
  Clock3,
  Trash2,
  AlertCircle,
  RotateCcw,
} from "lucide-react";
import { compareToCsv, downloadTextFile } from "../lib/export";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as ReTooltip,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import { useSimStore } from "../store/simStore";
import { fetchPresets, type Preset, type CompareEntry, type AlgorithmName } from "../api/client";

/* ------------------------------------------------------------------ */
/* Constants                                                          */
/* ------------------------------------------------------------------ */

const ALL_ALGORITHMS: {
  value: AlgorithmName;
  label: string;
  short: string;
  color: string;
}[] = [
  { value: "wait_die", label: "Wait-Die", short: "Wait-Die", color: "#2563eb" },
  { value: "wound_wait", label: "Wound-Wait", short: "Wound-Wait", color: "#7c3aed" },
  { value: "no_wait", label: "No-Wait", short: "No-Wait", color: "#dc2626" },
  { value: "conservative_2pl", label: "Conservative 2PL", short: "Conserv. 2PL", color: "#0891b2" },
  { value: "hierarchical", label: "Hierarchical", short: "Hierarchical", color: "#16a34a" },
  { value: "havenders", label: "HaVenders", short: "HaVenders", color: "#ea580c" },
  { value: "timeout_based", label: "Timeout-Based", short: "Timeout", color: "#ca8a04" },
  { value: "randomized_backoff", label: "Randomized Backoff", short: "Rand. Backoff", color: "#db2777" },
  { value: "resource_preemption", label: "Resource Preemption", short: "Preemption", color: "#0d9488" },
];

const colorOf = (name: string) => ALL_ALGORITHMS.find((a) => a.value === name)?.color ?? "#64748b";
const labelOf = (name: string) => ALL_ALGORITHMS.find((a) => a.value === name)?.label ?? name;
const shortOf = (name: string) => ALL_ALGORITHMS.find((a) => a.value === name)?.short ?? name;

type NumericKey = Exclude<keyof CompareEntry, "algorithm" | "stopped_reason">;

const METRICS: { key: NumericKey; label: string; shortLabel: string; lowerIsBetter: boolean }[] = [
  { key: "total_aborts", label: "Total Aborts", shortLabel: "Aborts", lowerIsBetter: true },
  { key: "avg_waiting_time", label: "Avg Wait", shortLabel: "Avg Wait", lowerIsBetter: true },
  { key: "throughput", label: "Throughput", shortLabel: "Throughput", lowerIsBetter: false },
  { key: "starvation_count", label: "Starvation", shortLabel: "Starvation", lowerIsBetter: true },
  { key: "total_deadlocks", label: "Deadlocks", shortLabel: "Deadlocks", lowerIsBetter: true },
  { key: "makespan", label: "Makespan", shortLabel: "Makespan", lowerIsBetter: true },
];

/** 0–100, higher is better. Guard zero-range. */
export function norm(v: number, min: number, max: number, lowerIsBetter: boolean): number {
  if (max === min) return 100;
  const t = (v - min) / (max - min);
  return Math.round((lowerIsBetter ? 1 - t : t) * 100);
}

function range(results: CompareEntry[], key: NumericKey) {
  const vals = results.map((r) => r[key]);
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

/** Composite score 0–100 (higher better), weighted across key metrics. */
export function compositeScores(results: CompareEntry[]): Map<string, number> {
  const weights: Partial<Record<NumericKey, number>> = {
    throughput: 25,
    total_aborts: 20,
    avg_waiting_time: 15,
    total_deadlocks: 15,
    makespan: 10,
    starvation_count: 10,
    avg_restarts: 5,
  };
  const allKeys: { key: NumericKey; lowerIsBetter: boolean }[] = [
    { key: "total_aborts", lowerIsBetter: true },
    { key: "avg_waiting_time", lowerIsBetter: true },
    { key: "max_waiting_time", lowerIsBetter: true },
    { key: "throughput", lowerIsBetter: false },
    { key: "makespan", lowerIsBetter: true },
    { key: "starvation_count", lowerIsBetter: true },
    { key: "avg_restarts", lowerIsBetter: true },
    { key: "total_deadlocks", lowerIsBetter: true },
    { key: "total_events", lowerIsBetter: true },
  ];
  const out = new Map<string, number>();
  for (const r of results) {
    let score = 0;
    for (const m of allKeys) {
      const w = weights[m.key] ?? 0;
      if (!w) continue;
      const { min, max } = range(results, m.key);
      score += w * (norm(r[m.key], min, max, m.lowerIsBetter) / 100);
      if (m.key === "throughput" && r.stopped_reason !== "completed") score -= 10;
    }
    out.set(r.algorithm, Math.max(0, Math.round(score)));
  }
  return out;
}

export function bestReason(best: CompareEntry, results: CompareEntry[], tiedCount = 1): string {
  if (tiedCount > 1) {
    return tiedCount === results.length
      ? `All ${results.length} algorithms tied with identical metrics on this workload.`
      : `${tiedCount} algorithms tied for best with identical top metrics.`;
  }
  const facts: string[] = [];
  const isMin = (k: NumericKey) => best[k] === range(results, k).min;
  const isMax = (k: NumericKey) => best[k] === range(results, k).max;
  if (best.total_deadlocks === 0) facts.push("zero deadlocks");
  if (isMax("throughput") && best.throughput > 0) facts.push(`highest throughput (${best.throughput.toFixed(3)})`);
  if (isMin("total_aborts")) facts.push(`fewest aborts (${best.total_aborts})`);
  if (isMin("avg_waiting_time")) facts.push(`lowest wait (${best.avg_waiting_time.toFixed(1)}t)`);
  if (isMin("makespan")) facts.push(`fastest makespan (${best.makespan}t)`);
  if (best.starvation_count === 0) facts.push("no starvation");
  const top = facts.slice(0, 3);
  const sum = top.length ? top.join(", ") : "the best overall balance";
  return best.stopped_reason === "completed"
    ? `${labelOf(best.algorithm)} finished with ${sum}.`
    : `${labelOf(best.algorithm)} scored highest (${sum}), stopped by "${best.stopped_reason}".`;
}

/** Generate a clear, metric-backed rationale for each algorithm in the ranked results. */
export function algorithmEvaluationReason(
  entry: CompareEntry,
  best: CompareEntry,
  results: CompareEntry[],
  rank: number,
  isTopTied: boolean
): string {
  const isMin = (k: NumericKey) => entry[k] === range(results, k).min;
  const isMax = (k: NumericKey) => entry[k] === range(results, k).max;

  if (rank === 1 || isTopTied) {
    const strengths: string[] = [];
    if (entry.total_deadlocks === 0) strengths.push("0 deadlocks");
    if (isMax("throughput") && entry.throughput > 0) strengths.push(`best throughput (${entry.throughput.toFixed(3)})`);
    if (isMin("avg_waiting_time")) strengths.push(`lowest AWT (${entry.avg_waiting_time.toFixed(1)}t)`);
    if (isMin("total_aborts")) strengths.push(`fewest aborts (${entry.total_aborts})`);
    if (entry.starvation_count === 0) strengths.push("no starvation");
    const detail = strengths.length ? strengths.slice(0, 3).join(" · ") : "strongest balance";
    return isTopTied ? `Tied #1 — ${detail}` : `Best (#1) — ${detail}`;
  }

  if (entry.stopped_reason === "deadlock") {
    return `Halted by ${entry.total_deadlocks} deadlock cycle${entry.total_deadlocks === 1 ? "" : "s"}`;
  }
  if (entry.stopped_reason === "livelock") {
    return `Stalled in livelock (${entry.total_aborts} aborts)`;
  }

  const gaps: string[] = [];
  if (entry.stopped_reason !== "completed" && best.stopped_reason === "completed") {
    gaps.push(`stopped (${entry.stopped_reason.replace(/_/g, " ")})`);
  }
  if (entry.total_aborts > best.total_aborts) {
    gaps.push(`${entry.total_aborts} aborts vs ${best.total_aborts}`);
  }
  if (entry.avg_waiting_time > best.avg_waiting_time + 0.05) {
    gaps.push(`${entry.avg_waiting_time.toFixed(1)}t wait vs ${best.avg_waiting_time.toFixed(1)}t`);
  }
  if (entry.throughput < best.throughput - 0.001) {
    gaps.push(`lower throughput`);
  }
  if (entry.starvation_count > best.starvation_count) {
    gaps.push(`${entry.starvation_count} starved`);
  }

  if (gaps.length) return `Trailed #1: ${gaps.slice(0, 2).join(", ")}`;
  return `Completed close to #1`;
}

const fmt = (key: NumericKey, v: number) =>
  key === "throughput"
    ? v.toFixed(3)
    : key === "avg_waiting_time" || key === "avg_restarts"
    ? v.toFixed(2)
    : String(v);

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export function ComparePage() {
  const {
    processes,
    resources,
    maxTicks,
    seed,
    params,
    compareResults,
    setMaxTicks,
    setSeed,
    loadPreset,
    clearPreset,
    runCompare,
    setView,
    activePreset,
    clearResults,
  } = useSimStore();

  const [presets, setPresets] = React.useState<Preset[]>([]);
  const [loadingPresets, setLoadingPresets] = React.useState(false);
  const [presetError, setPresetError] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<AlgorithmName[]>(ALL_ALGORITHMS.map((a) => a.value));
  const [running, setRunning] = React.useState(false);
  const lastAutoKeyRef = React.useRef<string>("");
  const runSeqRef = React.useRef(0);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingPresets(true);
      try {
        const data = await fetchPresets();
        if (!cancelled) setPresets(data);
      } catch {
        if (!cancelled) setPresetError("Could not load presets — is the backend running on :8000?");
      } finally {
        if (!cancelled) setLoadingPresets(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const workloadKey = React.useMemo(
    () =>
      JSON.stringify({
        preset: activePreset?.name ?? null,
        maxTicks,
        seed: seed ?? null,
        params,
        processes: processes.map((p) => ({
          id: p.id,
          priority: p.priority,
          timestamp: p.timestamp,
          arrival_tick: p.arrival_tick,
          plan: p.plan,
        })),
        resources: resources.map((r) => ({
          id: r.id,
          instances: r.instances,
          order: r.order,
        })),
      }),
    [activePreset?.name, maxTicks, seed, params, processes, resources]
  );

  const toggle = (a: AlgorithmName) =>
    setSelected((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const run = React.useCallback(async () => {
    if (!selected.length || !processes.length) return;
    const seq = ++runSeqRef.current;
    setRunning(true);
    const ordered = ALL_ALGORITHMS.map((a) => a.value).filter((v) => selected.includes(v));
    try {
      await runCompare(ordered);
    } finally {
      if (runSeqRef.current === seq) setRunning(false);
    }
  }, [selected, processes.length, runCompare]);

  // Automatically compare algorithms for the currently selected workload/preset
  React.useEffect(() => {
    if (!processes.length || !selected.length) return;
    if (compareResults && lastAutoKeyRef.current === workloadKey) return;
    if (lastAutoKeyRef.current === workloadKey) return;
    lastAutoKeyRef.current = workloadKey;
    void run();
  }, [workloadKey, processes.length, selected.length, compareResults, run]);

  const scenarioPresets = React.useMemo(
    () => presets.filter((p) => !p.recommended_algorithm),
    [presets]
  );
  const algoPresets = React.useMemo(
    () => presets.filter((p) => Boolean(p.recommended_algorithm)),
    [presets]
  );

  const results = compareResults?.algorithms ?? [];
  const scores = React.useMemo(() => (results.length ? compositeScores(results) : new Map<string, number>()), [results]);
  const ranked = React.useMemo(
    () => [...results].sort((a, b) => (scores.get(b.algorithm) ?? 0) - (scores.get(a.algorithm) ?? 0)),
    [results, scores]
  );
  const rankMap = React.useMemo(() => {
    const m = new Map<string, number>();
    let currentRank = 1;
    ranked.forEach((entry, idx) => {
      if (idx > 0 && (scores.get(entry.algorithm) ?? 0) < (scores.get(ranked[idx - 1].algorithm) ?? 0)) {
        currentRank = idx + 1;
      }
      m.set(entry.algorithm, currentRank);
    });
    return m;
  }, [ranked, scores]);

  const best = ranked[0];
  const tied = React.useMemo(() => {
    if (!results.length || !best) return [] as CompareEntry[];
    const top = scores.get(best.algorithm) ?? 0;
    return results.filter((r) => (scores.get(r.algorithm) ?? 0) === top);
  }, [results, scores, best]);
  const runnerUp = React.useMemo(() => {
    if (!results.length || !best || tied.length !== 1) return undefined;
    return ranked.find((r) => r.algorithm !== best.algorithm);
  }, [results.length, best, tied.length, ranked]);

  return (
    <div className="space-y-5 pb-8">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setView("simulator")}
            className="gap-1.5 bg-card h-8"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Simulator
          </Button>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
              <GitCompare className="h-5 w-5 text-primary" />
              Algorithm Comparison
            </h1>
            <p className="text-xs text-muted-foreground">
              Compare deadlock-prevention strategies on the same workload.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {results.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 bg-card h-8"
              onClick={() => downloadTextFile("deadlocklab-comparison.csv", compareToCsv(results))}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={loadingPresets || running}
            onClick={() => {
              clearResults();
              setSelected(ALL_ALGORITHMS.map((a) => a.value));
            }}
            className="gap-1.5 h-8 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
        </div>
      </div>

      {/* Streamlined Configuration Card */}
      <Card className="shadow-sm">
        <CardContent className="p-4 space-y-4">
          {/* Workload Row */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Workload
              </span>
              <span className="text-xs font-mono text-muted-foreground tabular-nums">
                {processes.length}P · {resources.length}R ·{" "}
                <span className="text-foreground font-sans font-medium">
                  {activePreset ? `Preset: ${activePreset.name.replace(/_/g, " ")}` : "Workload: None (Custom)"}
                </span>
              </span>
            </div>

            {presetError && <p className="text-xs text-destructive">{presetError}</p>}

            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={!activePreset ? "default" : "outline"}
                  onClick={() => clearPreset()}
                  disabled={loadingPresets}
                  className="h-8 text-xs px-3"
                >
                  None (Custom Workload)
                </Button>
                {scenarioPresets.map((p) => (
                  <Button
                    key={p.name}
                    size="sm"
                    variant={activePreset?.name === p.name ? "default" : "outline"}
                    onClick={() => loadPreset(p)}
                    disabled={loadingPresets}
                    className="h-8 text-xs px-3 capitalize"
                    title={p.description}
                  >
                    {p.name.replace(/_/g, " ")}
                  </Button>
                ))}
                {loadingPresets && (
                  <span className="inline-flex items-center gap-1.5" role="status" aria-label="Loading presets">
                    <Skeleton className="h-8 w-28" />
                    <Skeleton className="h-8 w-28" />
                  </span>
                )}
              </div>

              {algoPresets.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-slate-100">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    Algorithm Showcase Presets ({algoPresets.length})
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {algoPresets.map((p) => (
                      <Button
                        key={p.name}
                        size="sm"
                        variant={activePreset?.name === p.name ? "default" : "outline"}
                        onClick={() => loadPreset(p)}
                        disabled={loadingPresets}
                        className="h-7 text-xs px-2.5 capitalize gap-1.5"
                        title={`Best for ${p.recommended_algorithm?.replace(/_/g, " ")} — ${p.description}`}
                      >
                        <span>{p.recommended_algorithm?.replace(/_/g, " ")}</span>
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {activePreset?.description && (
                <p className="text-[11px] text-muted-foreground bg-muted/40 border rounded-md px-2.5 py-1.5">
                  {activePreset.description}
                </p>
              )}
            </div>
          </div>

          <Separator />

          {/* Algorithms Row */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Algorithms
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {selected.length} of {ALL_ALGORITHMS.length} selected
                </span>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => setSelected(ALL_ALGORITHMS.map((a) => a.value))}
                  disabled={running}
                >
                  All
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs text-muted-foreground"
                  onClick={() => setSelected([])}
                  disabled={running || !selected.length}
                >
                  Clear
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ALL_ALGORITHMS.map((a) => {
                const on = selected.includes(a.value);
                return (
                  <button
                    key={a.value}
                    type="button"
                    onClick={() => toggle(a.value)}
                    aria-pressed={on}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-all",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "border-slate-300 bg-slate-900/5 text-foreground shadow-sm"
                        : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-slate-300 opacity-70"
                    )}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{ background: a.color, opacity: on ? 1 : 0.45 }}
                    />
                    <span>{a.label}</span>
                    {on && <Check className="h-3 w-3 text-primary shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <Separator />

          {/* Run Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="cmp-maxTicks" className="text-xs text-muted-foreground flex items-center gap-1 whitespace-nowrap">
                  <Clock3 className="h-3.5 w-3.5" /> Max ticks
                </label>
                <Input
                  id="cmp-maxTicks"
                  type="number"
                  value={maxTicks}
                  min={1}
                  max={10000}
                  onChange={(e) => setMaxTicks(Number(e.target.value) || 1)}
                  className="h-8 w-24 text-xs font-mono"
                />
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="cmp-seed" className="text-xs text-muted-foreground whitespace-nowrap">
                  Seed
                </label>
                <Input
                  id="cmp-seed"
                  type="number"
                  value={seed ?? ""}
                  placeholder="Optional"
                  className="h-8 w-24 text-xs font-mono"
                  onChange={(e) => setSeed(e.target.value ? Number(e.target.value) : undefined)}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              {compareResults && (
                <Button variant="ghost" onClick={clearResults} disabled={running} size="sm" className="h-8 gap-1.5 text-muted-foreground">
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </Button>
              )}
              <Button
                onClick={run}
                disabled={running || !selected.length || processes.length === 0}
                size="sm"
                className="h-8 gap-1.5 px-4"
              >
                {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                {running ? "Running…" : `Run (${selected.length})`}
              </Button>
            </div>
          </div>

          {processes.length === 0 && (
            <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 flex items-center gap-2 text-xs text-red-700 font-medium">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              Select a preset or add processes in the Simulator before running.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Running Skeleton */}
      {running && results.length === 0 && (
        <div className="space-y-4" role="status" aria-label="Comparison running">
          <Skeleton className="h-24 w-full rounded-lg" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-64 w-full rounded-lg" />
          </div>
        </div>
      )}

      {/* Results */}
      {results.length > 0 && best && (
        <div className="space-y-5">
          {/* 1. Winner Banner */}
          <BestCard best={best} runnerUp={runnerUp} results={results} scores={scores} tied={tied} />

          {/* 2. Clean 2x2 Key Metric Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <MetricBarChart
              title="Throughput"
              hint="Higher is better"
              dataKey="throughput"
              unit="proc/t"
              ranked={ranked}
              bestAlgorithms={tied.map((r) => r.algorithm)}
            />
            <MetricBarChart
              title="Average Waiting Time"
              hint="Lower is better"
              dataKey="avg_waiting_time"
              unit="ticks"
              ranked={ranked}
              bestAlgorithms={tied.map((r) => r.algorithm)}
            />
            <MetricBarChart
              title="Total Aborts"
              hint="Lower is better"
              dataKey="total_aborts"
              unit="aborts"
              ranked={ranked}
              bestAlgorithms={tied.map((r) => r.algorithm)}
            />
            <MetricBarChart
              title="Starvation"
              hint="Lower is better"
              dataKey="starvation_count"
              unit="procs"
              ranked={ranked}
              bestAlgorithms={tied.map((r) => r.algorithm)}
            />
          </div>

          {/* 3. Unified Ranking & Comparison Table */}
          <RankingTable
            results={results}
            scores={scores}
            rankMap={rankMap}
            best={best}
            bestAlgorithms={tied.map((r) => r.algorithm)}
            presetTargetAlgorithm={activePreset?.recommended_algorithm}
          />
        </div>
      )}

      {!results.length && !running && (
        <Card className="border-dashed bg-card/60">
          <CardContent className="py-10 text-center text-muted-foreground">
            <BarChart3 className="h-8 w-8 mx-auto mb-2.5 opacity-35" />
            <p className="text-sm font-medium text-foreground">Ready to compare</p>
            <p className="text-xs mt-1">
              Pick a workload and algorithms above, then click <strong className="text-foreground">Run</strong>.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Winner Summary Banner                                              */
/* ------------------------------------------------------------------ */

function BestCard({
  best,
  runnerUp,
  results,
  scores,
  tied,
}: {
  best: CompareEntry;
  runnerUp?: CompareEntry;
  results: CompareEntry[];
  scores: Map<string, number>;
  tied: CompareEntry[];
}) {
  const reason = bestReason(best, results, tied.length);
  const score = scores.get(best.algorithm) ?? 0;
  const isTie = tied.length > 1;

  return (
    <Card className="relative overflow-hidden border-slate-200 bg-card shadow-sm">
      <div className="absolute left-0 top-0 bottom-0 w-1" style={{ background: colorOf(best.algorithm) }} />
      <CardContent className="p-4 pl-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
            style={{ background: colorOf(best.algorithm) }}
          >
            <Award className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {isTie ? "Best algorithms for this workload (tied)" : "Best algorithm"}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-mono text-[11px] font-semibold">
                {score}/100
              </span>
            </div>
            <h2 className="text-lg font-bold text-foreground truncate mt-0.5">
              {isTie ? tied.map((r) => labelOf(r.algorithm)).join(" · ") : labelOf(best.algorithm)}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {reason}
              {runnerUp && (
                <span>
                  {" "}Runner-up: <span className="font-medium text-foreground">{labelOf(runnerUp.algorithm)}</span> ({scores.get(runnerUp.algorithm) ?? 0}/100).
                </span>
              )}
            </p>
          </div>
        </div>

        {/* 4 Clean Key Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 lg:gap-6 shrink-0 border-t lg:border-t-0 lg:border-l pt-3 lg:pt-0 lg:pl-6">
          <div>
            <div className="text-[11px] text-muted-foreground">Total Aborts</div>
            <div className="font-mono text-base font-semibold tabular-nums text-foreground">{best.total_aborts}</div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Avg Wait</div>
            <div className="font-mono text-base font-semibold tabular-nums text-foreground">
              {best.avg_waiting_time.toFixed(1)}<span className="text-xs font-normal text-muted-foreground">t</span>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Throughput</div>
            <div className="font-mono text-base font-semibold tabular-nums text-foreground">{best.throughput.toFixed(3)}</div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground">Starvation</div>
            <div className={cn("font-mono text-base font-semibold tabular-nums", best.starvation_count > 0 ? "text-amber-600" : "text-emerald-600")}>
              {best.starvation_count}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Clean Horizontal Bar Chart                                         */
/* ------------------------------------------------------------------ */

function ChartTooltip({
  active,
  payload,
  dataKey,
  unit,
}: {
  active?: boolean;
  payload?: any[];
  dataKey: NumericKey;
  unit: string;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-md border bg-card px-2.5 py-1.5 shadow-md text-xs">
      <div className="flex items-center gap-1.5 font-medium text-foreground">
        <span className="h-2 w-2 rounded-full" style={{ background: colorOf(item.algorithm) }} />
        <span>{item.full}</span>
      </div>
      <div className="font-mono text-muted-foreground mt-0.5">
        {fmt(dataKey, item.value)} {unit}
      </div>
    </div>
  );
}

function MetricBarChart({
  title,
  hint,
  dataKey,
  unit,
  ranked,
  bestAlgorithms,
}: {
  title: string;
  hint: string;
  dataKey: NumericKey;
  unit: string;
  ranked: CompareEntry[];
  bestAlgorithms: string[];
}) {
  const data = ranked.map((r) => ({
    name: shortOf(r.algorithm),
    full: labelOf(r.algorithm),
    algorithm: r.algorithm,
    value: r[dataKey],
    formatted: fmt(dataKey, r[dataKey]),
  }));

  const chartHeight = Math.max(190, data.length * 30);

  return (
    <Card className="shadow-sm">
      <CardHeader className="px-4 pt-3.5 pb-1.5 flex flex-row items-baseline justify-between space-y-0">
        <CardTitle className="text-sm font-semibold text-foreground">{title}</CardTitle>
        <span className="text-[11px] text-muted-foreground">{hint}</span>
      </CardHeader>
      <CardContent className="px-3 pb-3.5 pt-1">
        <div style={{ height: chartHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ top: 2, right: 44, left: 4, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
              <XAxis
                type="number"
                tick={{ fontSize: 10, fill: "#94a3b8" }}
                axisLine={false}
                tickLine={false}
                allowDecimals={dataKey === "throughput" || dataKey === "avg_waiting_time"}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={90}
                tick={{ fontSize: 11, fill: "#334155", fontWeight: 500 }}
                axisLine={false}
                tickLine={false}
              />
              <ReTooltip
                cursor={{ fill: "rgba(148, 163, 184, 0.08)" }}
                content={<ChartTooltip dataKey={dataKey} unit={unit} />}
              />
              <Bar dataKey="value" radius={[0, 5, 5, 0]} barSize={16}>
                {data.map((d) => {
                  const isWinner = bestAlgorithms.includes(d.algorithm);
                  return (
                    <Cell
                      key={d.algorithm}
                      fill={colorOf(d.algorithm)}
                      fillOpacity={isWinner ? 1 : 0.65}
                    />
                  );
                })}
                <LabelList
                  dataKey="formatted"
                  position="right"
                  style={{ fontSize: 10.5, fill: "#475569", fontFamily: "JetBrains Mono, monospace", fontWeight: 500 }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Unified Sortable Ranking Table                                     */
/* ------------------------------------------------------------------ */

type SortKey = NumericKey | "score" | "algorithm" | "stopped_reason";

function RankingTable({
  results,
  scores,
  rankMap,
  best,
  bestAlgorithms,
  presetTargetAlgorithm,
}: {
  results: CompareEntry[];
  scores: Map<string, number>;
  rankMap: Map<string, number>;
  best: CompareEntry;
  bestAlgorithms: string[];
  presetTargetAlgorithm?: AlgorithmName;
}) {
  const [sortKey, setSortKey] = React.useState<SortKey>("score");
  const [dir, setDir] = React.useState<1 | -1>(-1);

  const sorted = React.useMemo(() => {
    const val = (r: CompareEntry): number | string =>
      sortKey === "score"
        ? scores.get(r.algorithm) ?? 0
        : sortKey === "algorithm"
        ? labelOf(r.algorithm)
        : r[sortKey];
    return [...results].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      const cmp = typeof va === "string" ? va.localeCompare(String(vb)) : Number(va) - Number(vb);
      return cmp * dir;
    });
  }, [results, scores, sortKey, dir]);

  const bestByMetric = React.useMemo(() => {
    const m = new Map<NumericKey, number>();
    for (const metric of METRICS) {
      const { min, max } = range(results, metric.key);
      m.set(metric.key, metric.lowerIsBetter ? min : max);
    }
    return m;
  }, [results]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(key);
      const metric = METRICS.find((m) => m.key === key);
      if (key === "algorithm") setDir(1);
      else if (key === "score" || key === "stopped_reason") setDir(-1);
      else setDir(metric?.lowerIsBetter ? 1 : -1);
    }
  };

  const sortIcon = (key: SortKey) =>
    sortKey === key ? (
      dir === 1 ? (
        <ArrowUp className="h-3 w-3 text-primary" />
      ) : (
        <ArrowDown className="h-3 w-3 text-primary" />
      )
    ) : (
      <ArrowUpDown className="h-3 w-3 opacity-35" />
    );

  const stoppedColors: Record<string, string> = {
    completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    deadlock: "bg-red-50 text-red-700 border-red-200",
    livelock: "bg-amber-50 text-amber-700 border-amber-200",
    max_ticks: "bg-slate-100 text-slate-700 border-slate-200",
  };

  return (
    <Card className="shadow-sm">
      <CardHeader className="px-4 pt-4 pb-2.5">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <TableProperties className="h-4 w-4 text-primary" />
          Algorithm Ranking
        </CardTitle>
        <CardDescription className="text-xs">
          Click any header to sort. Highlighted values lead their column.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto border-t">
          <table className="w-full text-xs tabular-nums">
            <thead className="bg-muted/40 text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2.5 text-left font-medium w-14">Rank</th>
                <th className="px-3 py-2.5 text-left font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("algorithm")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Algorithm {sortIcon("algorithm")}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-right font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("score")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Score {sortIcon("score")}
                  </button>
                </th>
                <th className="px-3 py-2.5 text-left font-medium">
                  <button
                    type="button"
                    onClick={() => toggleSort("stopped_reason")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Status {sortIcon("stopped_reason")}
                  </button>
                </th>
                {METRICS.map((m) => (
                  <th key={m.key} className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort(m.key)}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      {m.shortLabel} {sortIcon(m.key)}
                    </button>
                  </th>
                ))}
                <th className="px-4 py-2.5 text-left font-medium">Summary</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => {
                const rank = rankMap.get(r.algorithm) ?? 1;
                const score = scores.get(r.algorithm) ?? 0;
                const isBest = bestAlgorithms.includes(r.algorithm);
                const summary = algorithmEvaluationReason(
                  r,
                  best,
                  results,
                  rank,
                  isBest && bestAlgorithms.length > 1
                );

                return (
                  <tr
                    key={r.algorithm}
                    className={cn(
                      "border-b last:border-0 hover:bg-muted/30 transition-colors",
                      isBest && "bg-primary/[0.03]"
                    )}
                  >
                    <td className="px-4 py-2.5 font-mono">
                      <span
                        className={cn(
                          "inline-flex items-center justify-center min-w-[2rem] px-1.5 py-0.5 rounded text-[11px] font-semibold",
                          isBest
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        #{rank}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2 font-medium text-foreground">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ background: colorOf(r.algorithm) }} />
                        {labelOf(r.algorithm)}
                        {presetTargetAlgorithm === r.algorithm && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
                            Preset target
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div className="w-12 h-1.5 rounded-full bg-muted overflow-hidden hidden sm:block">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${score}%`, background: colorOf(r.algorithm) }}
                          />
                        </div>
                        <span className="font-mono font-semibold text-foreground w-7 text-right">{score}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-full border text-[10.5px] font-medium capitalize",
                          stoppedColors[r.stopped_reason] ?? stoppedColors.max_ticks
                        )}
                      >
                        {r.stopped_reason.replace(/_/g, " ")}
                      </span>
                    </td>
                    {METRICS.map((m) => {
                      const isColBest = r[m.key] === bestByMetric.get(m.key);
                      return (
                        <td
                          key={m.key}
                          className={cn(
                            "px-3 py-2.5 text-right font-mono whitespace-nowrap",
                            isColBest ? "font-semibold text-emerald-700" : "text-slate-600"
                          )}
                        >
                          {fmt(m.key, r[m.key])}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5 text-muted-foreground min-w-[200px]">{summary}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
