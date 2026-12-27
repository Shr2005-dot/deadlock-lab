"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Skeleton } from "../components/ui/skeleton";
import {
  SlidersHorizontal,
  Play,
  RefreshCw,
  Award,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  AlertCircle,
  Loader2,
  Lock,
} from "lucide-react";
import { useSimStore } from "../store/simStore";
import { fetchPresets, type Preset, type RecommendedParamEntry, type AlgorithmName } from "../api/client";
import { Separator } from "../components/ui/separator";

const ALGO_COLORS: Record<AlgorithmName, string> = {
  wait_die: "#2563eb",
  wound_wait: "#7c3aed",
  no_wait: "#dc2626",
  conservative_2pl: "#0891b2",
  hierarchical: "#16a34a",
  havenders: "#ea580c",
  timeout_based: "#ca8a04",
  randomized_backoff: "#db2777",
  resource_preemption: "#0d9488",
};

function formatParamChips(entry: RecommendedParamEntry, maxTicks: number, seed?: number) {
  const p = entry.recommended_params;
  const chips: { label: string; value: string; highlight?: boolean }[] = [];

  if (entry.algorithm === "timeout_based") {
    chips.push({ label: "timeout", value: `${String(p.timeout ?? 5)} ticks`, highlight: true });
  } else if (entry.algorithm === "randomized_backoff") {
    chips.push({ label: "backoff_min", value: `${String(p.backoff_min ?? 1)}t`, highlight: true });
    chips.push({ label: "backoff_max", value: `${String(p.backoff_max ?? 5)}t`, highlight: true });
  } else if (entry.algorithm === "havenders") {
    chips.push({
      label: "request_all",
      value: p.havender_request_all ? "ON" : "OFF",
      highlight: Boolean(p.havender_request_all),
    });
    chips.push({
      label: "release_on_deny",
      value: p.havender_release_on_deny ? "ON" : "OFF",
      highlight: Boolean(p.havender_release_on_deny),
    });
    chips.push({
      label: "ascending_order",
      value: p.havender_ascending_order ? "ON" : "OFF",
      highlight: Boolean(p.havender_ascending_order),
    });
  } else if (entry.algorithm === "resource_preemption") {
    chips.push({
      label: "aging_enabled",
      value: p.aging_enabled ? "ON" : "OFF",
      highlight: Boolean(p.aging_enabled),
    });
    if (p.aging_enabled) {
      chips.push({
        label: "aging_threshold",
        value: `${String(p.aging_threshold ?? 10)}t`,
        highlight: true,
      });
    }
    const prios = p.priorities as Record<string, number> | undefined;
    if (prios && Object.keys(prios).length > 0) {
      const summary = Object.entries(prios)
        .slice(0, 3)
        .map(([k, v]) => `${k}:${v}`)
        .join(", ");
      chips.push({
        label: "priorities",
        value: Object.keys(prios).length > 3 ? `${summary}…` : summary,
      });
    }
  } else if (entry.algorithm === "wait_die" || entry.algorithm === "wound_wait") {
    chips.push({ label: "rule", value: "process timestamps" });
    chips.push({ label: "tie_break", value: "lower ts = older" });
  } else if (entry.algorithm === "hierarchical") {
    chips.push({ label: "rule", value: "resource order ↑" });
  } else if (entry.algorithm === "conservative_2pl") {
    chips.push({ label: "rule", value: "all planned locks upfront" });
  } else {
    chips.push({ label: "rule", value: "instant abort on busy" });
  }

  chips.push({ label: "max_ticks", value: String(maxTicks) });
  if (seed !== undefined) chips.push({ label: "seed", value: String(seed) });

  return chips;
}

export function ParametersPage() {
  const {
    processes,
    resources,
    maxTicks,
    seed,
    activePreset,
    optimizedParams,
    optimizeParams,
    applyRecommendedParams,
    loadPreset,
    clearPreset,
  } = useSimStore();

  const [presets, setPresets] = React.useState<Preset[]>([]);
  const [loadingPresets, setLoadingPresets] = React.useState(false);
  const [presetError, setPresetError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [filter, setFilter] = React.useState<"all" | "tunable" | "structural">("all");
  const lastRunKeyRef = React.useRef<string>("");
  const runSeqRef = React.useRef(0);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingPresets(true);
      try {
        const data = await fetchPresets();
        if (!cancelled) setPresets(data);
      } catch {
        if (!cancelled) setPresetError("Could not load presets — check backend connection.");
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
    [activePreset?.name, maxTicks, seed, processes, resources]
  );

  const runOptimize = React.useCallback(async () => {
    if (!processes.length) return;
    const seq = ++runSeqRef.current;
    setLoading(true);
    try {
      await optimizeParams();
    } finally {
      if (runSeqRef.current === seq) setLoading(false);
    }
  }, [processes.length, optimizeParams]);

  // Automatically compute best parameters for the currently selected workload/preset
  React.useEffect(() => {
    if (!processes.length) return;
    if (optimizedParams && lastRunKeyRef.current === workloadKey) return;
    if (lastRunKeyRef.current === workloadKey) return;
    lastRunKeyRef.current = workloadKey;
    void runOptimize();
  }, [workloadKey, processes.length, optimizedParams, runOptimize]);

  const scenarioPresets = React.useMemo(
    () => presets.filter((p) => !p.recommended_algorithm),
    [presets]
  );
  const algoPresets = React.useMemo(
    () => presets.filter((p) => Boolean(p.recommended_algorithm)),
    [presets]
  );

  const recs = optimizedParams?.recommendations ?? [];
  const filteredRecs = React.useMemo(() => {
    if (filter === "tunable") return recs.filter((r) => r.has_tunable_params);
    if (filter === "structural") return recs.filter((r) => !r.has_tunable_params);
    return recs;
  }, [recs, filter]);

  const bestAlgo = optimizedParams
    ? recs.find((r) => r.algorithm === optimizedParams.best_overall_algorithm)
    : undefined;

  return (
    <div className="space-y-5 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-primary" />
            Best Algorithm Parameters
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Empirically tested parameters across all 9 algorithms for{" "}
            <strong className="text-foreground">
              {activePreset ? activePreset.name.replace(/_/g, " ") : "your custom workload"}
            </strong>{" "}
            ({processes.length}P · {resources.length}R).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {processes.length > 0 && (
            <Button
              size="sm"
              onClick={() => {
                lastRunKeyRef.current = workloadKey;
                void runOptimize();
              }}
              disabled={loading}
              className="gap-1.5 h-8"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {loading ? "Testing scenarios…" : optimizedParams ? "Recompute" : "Find Best Parameters"}
            </Button>
          )}
        </div>
      </div>

      {/* Workload Preset Selector (synced with Simulator & Compare) */}
      <Card className="shadow-sm">
        <CardContent className="p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Workload Preset
            </span>
            <span className="text-xs font-mono text-muted-foreground tabular-nums">
              {processes.length}P · {resources.length}R ·{" "}
              <span className="text-foreground font-sans font-medium">
                {activePreset ? activePreset.name.replace(/_/g, " ") : "Custom Workload"}
              </span>
            </span>
          </div>

          {presetError && <p className="text-xs text-destructive">{presetError}</p>}

          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant={!activePreset ? "default" : "outline"}
                onClick={() => clearPreset()}
                disabled={loadingPresets}
                className="h-7 text-xs px-2.5"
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
                  className="h-7 text-xs px-2.5 capitalize"
                  title={p.description}
                >
                  {p.name.replace(/_/g, " ")}
                </Button>
              ))}
            </div>

            {algoPresets.length > 0 && (
              <>
                <Separator />
                <div className="space-y-1.5">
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
                        title={p.description}
                      >
                        <span>{p.recommended_algorithm?.replace(/_/g, " ")}</span>
                      </Button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {activePreset?.description && (
            <p className="text-[11px] text-muted-foreground bg-muted/40 border rounded-md px-2.5 py-1.5">
              {activePreset.description}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Empty state if no optimization available and not loading */}
      {!optimizedParams && !loading && processes.length > 0 && (
        <Card className="border-dashed bg-card">
          <CardContent className="py-10 text-center space-y-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary mx-auto">
              <Sparkles className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">
              Ready to optimize for {activePreset ? activePreset.name.replace(/_/g, " ") : "this workload"}
            </p>
            <Button size="sm" onClick={() => void runOptimize()} className="gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Analyze Current Workload
            </Button>
          </CardContent>
        </Card>
      )}

      {processes.length === 0 && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-center gap-2 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Add processes or load a preset in the Simulator before optimizing parameters.
        </div>
      )}

      {/* Loading skeletons */}
      {loading && recs.length === 0 && (
        <div className="space-y-4" role="status" aria-label="Optimizing parameters">
          <Skeleton className="h-24 w-full rounded-lg" />
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-60 w-full rounded-lg" />
            ))}
          </div>
        </div>
      )}

      {/* Results */}
      {optimizedParams && recs.length > 0 && (
        <div className="space-y-5">
          {/* Best Overall Summary Banner */}
          {bestAlgo && (
            <Card className="relative overflow-hidden border-slate-200 shadow-sm">
              <div
                className="absolute left-0 top-0 bottom-0 w-1.5"
                style={{ background: ALGO_COLORS[bestAlgo.algorithm] }}
              />
              <CardContent className="p-4 pl-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white"
                    style={{ background: ALGO_COLORS[bestAlgo.algorithm] }}
                  >
                    <Award className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Top Pick for This Workload
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-mono text-[11px] font-semibold">
                        {bestAlgo.score}/100
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-foreground mt-0.5">
                      {bestAlgo.label}
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">{bestAlgo.reason}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 border-t lg:border-t-0 lg:border-l pt-3 lg:pt-0 lg:pl-5 text-xs shrink-0">
                  <div>
                    <div className="text-[10.5px] text-muted-foreground">Avg Hold</div>
                    <div className="font-mono font-semibold text-foreground">
                      {optimizedParams.workload_summary.avg_hold_ticks}t
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-muted-foreground">Max Hold</div>
                    <div className="font-mono font-semibold text-foreground">
                      {optimizedParams.workload_summary.max_hold_ticks}t
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-muted-foreground">Lock Order</div>
                    <div
                      className={cn(
                        "font-semibold",
                        optimizedParams.workload_summary.has_order_violation
                          ? "text-amber-600"
                          : "text-emerald-700"
                      )}
                    >
                      {optimizedParams.workload_summary.has_order_violation ? "Out of order" : "Ascending"}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() =>
                      applyRecommendedParams(bestAlgo.algorithm, bestAlgo.recommended_params)
                    }
                    className="gap-1.5 h-8"
                  >
                    Apply Winner <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Filter pills */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "all", label: `All 9 Algorithms (${recs.length})` },
                  { id: "tunable", label: `Tunable Params (${recs.filter((r) => r.has_tunable_params).length})` },
                  { id: "structural", label: `Structural / Order (${recs.filter((r) => !r.has_tunable_params).length})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    "px-3 py-1 rounded-full text-xs font-medium border transition-colors",
                    filter === item.id
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground">
              Click <strong>Apply &amp; Simulate</strong> on any card to load its best setup.
            </span>
          </div>

          {/* 9 Algorithm Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredRecs.map((entry) => {
              const color = ALGO_COLORS[entry.algorithm];
              const isBest = entry.algorithm === optimizedParams.best_overall_algorithm;
              const isPresetTarget = activePreset?.recommended_algorithm === entry.algorithm;
              const improved = entry.score > entry.baseline_score;
              const chips = formatParamChips(entry, maxTicks, seed);

              return (
                <Card
                  key={entry.algorithm}
                  className={cn(
                    "flex flex-col shadow-sm transition-all",
                    isBest && "border-primary/50 ring-1 ring-primary/20",
                    !isBest && isPresetTarget && "border-emerald-300 ring-1 ring-emerald-200/70"
                  )}
                >
                  <CardHeader className="px-4 pt-4 pb-2.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CardTitle className="text-sm font-semibold flex items-center gap-2 flex-wrap">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: color }} />
                          <span className="truncate">{entry.label}</span>
                          {isBest && (
                            <span className="px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[10px] font-semibold">
                              Best
                            </span>
                          )}
                          {isPresetTarget && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-semibold">
                              Preset target
                            </span>
                          )}
                        </CardTitle>
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
                          <Lock className="h-3 w-3 shrink-0" />
                          <span className="truncate">Breaks: {entry.breaks_coffman}</span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="font-mono text-sm font-bold text-foreground">
                          {entry.score}
                          <span className="text-[11px] font-normal text-muted-foreground">/100</span>
                        </span>
                        {improved && (
                          <div className="text-[10px] font-medium text-emerald-700">
                            +{entry.score - entry.baseline_score} vs default
                          </div>
                        )}
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="px-4 pb-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-3">
                      {/* Recommended Parameters Chips */}
                      <div className="rounded-lg bg-slate-50 border p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                          <span>Best Parameters</span>
                          {entry.candidates_tested > 1 && (
                            <span className="font-mono normal-case font-normal">
                              {entry.candidates_tested} tested
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {chips.map((c) => (
                            <span
                              key={c.label}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono",
                                c.highlight
                                  ? "bg-white border-primary/40 text-slate-900 font-semibold shadow-sm"
                                  : "bg-white/70 border-slate-200 text-slate-600"
                              )}
                            >
                              <span className="text-slate-400">{c.label}=</span>
                              <span>{c.value}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Key Metrics */}
                      <div className="grid grid-cols-4 gap-1 sm:gap-2 text-center border rounded-lg py-2 px-1 bg-card text-[10.5px] sm:text-[11px] font-mono tabular-nums">
                        <div>
                          <span className="block text-[9.5px] font-sans text-muted-foreground">Aborts</span>
                          <span className="font-semibold text-foreground">{entry.metrics.total_aborts}</span>
                        </div>
                        <div>
                          <span className="block text-[9.5px] font-sans text-muted-foreground">Avg Wait</span>
                          <span className="font-semibold text-foreground">
                            {entry.metrics.avg_waiting_time.toFixed(1)}t
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9.5px] font-sans text-muted-foreground">Thruput</span>
                          <span className="font-semibold text-foreground">
                            {entry.metrics.throughput.toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9.5px] font-sans text-muted-foreground">Starved</span>
                          <span
                            className={cn(
                              "font-semibold",
                              entry.metrics.starvation_count > 0 ? "text-amber-600" : "text-emerald-700"
                            )}
                          >
                            {entry.metrics.starvation_count}
                          </span>
                        </div>
                      </div>

                      {/* Guidance bullets */}
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {entry.workload_advice.map((tip) => (
                          <li key={tip} className="flex items-start gap-1.5 leading-snug">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Button
                      variant={isBest ? "default" : "outline"}
                      size="sm"
                      className="w-full h-8 gap-1.5 text-xs mt-1"
                      onClick={() =>
                        applyRecommendedParams(entry.algorithm, entry.recommended_params)
                      }
                    >
                      <Play className="h-3 w-3" /> Apply &amp; Simulate
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
