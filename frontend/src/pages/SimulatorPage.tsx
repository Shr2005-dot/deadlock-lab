"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Separator } from "../components/ui/separator";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import {
  Plus,
  Trash2,
  Play,
  Pause,
  Save,
  Database,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Check,
  Cpu,
  Network,
  Activity,
  List,
  Info,
  Loader2,
  Clock3,
} from "lucide-react";
import { useSimStore } from "../store/simStore";
import {
  fetchPresets,
  fetchAlgorithms,
  saveRunToHistory,
  type Preset,
  type Process,
  type Step,
  type Resource,
  type SimulationParams,
  type AlgorithmName,
  type AlgorithmInfo,
  type SimulationResult,
} from "../api/client";
import { SimulatorCanvas } from "../components/simulator/SimulatorCanvas";
import { PlaybackControls, LogPanel } from "../components/simulator/PlaybackControls";
import { Skeleton } from "../components/ui/skeleton";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { TooltipLabel } from "../components/ui/tooltip-label";
import { Tooltip, FieldRoleContent } from "../components/ui/tooltip";
import { useSpacePlaybackShortcut } from "../lib/keyboard";
import { getTooltip, WORKLOAD_FIELD_ROLES } from "../lib/tooltipDescriptions";
import { toast } from "sonner";

const FALLBACK_ALGORITHMS: { name: AlgorithmName; label: string }[] = [
  { name: "wait_die", label: "Wait-Die" },
  { name: "wound_wait", label: "Wound-Wait" },
  { name: "no_wait", label: "No-Wait" },
  { name: "conservative_2pl", label: "Conservative 2PL" },
  { name: "hierarchical", label: "Hierarchical" },
  { name: "havenders", label: "HaVenders" },
  { name: "timeout_based", label: "Timeout-Based" },
  { name: "randomized_backoff", label: "Randomized Backoff" },
  { name: "resource_preemption", label: "Resource Preemption" },
];

export function SimulatorPage() {
  const {
    processes,
    resources,
    selectedAlgorithm,
    params,
    maxTicks,
    seed,
    result,
    metrics,
    currentTick,
    isPlaying,
    isStreaming,
    speed,
    activePreset,
    selectedNodeId,
    addProcess,
    removeProcess,
    updateProcess,
    addStepToProcess,
    removeStepFromProcess,
    reorderStep,
    addResource,
    removeResource,
    updateResource,
    setAlgorithm,
    setParam,
    setMaxTicks,
    setSeed,
    loadPreset,
    clearPreset,
    clearResults,
    setSelectedNodeId,
    buildConfig,
    runSimulation,
    setCurrentTick,
    play,
    pause,
    stepForward,
  } = useSimStore();

  const [presets, setPresets] = React.useState<Preset[]>([]);
  const [loadingPresets, setLoadingPresets] = React.useState(false);
  const [algorithms, setAlgorithms] = React.useState<AlgorithmInfo[]>([]);
  const [loadingAlgorithms, setLoadingAlgorithms] = React.useState(true);
  const [savingRun, setSavingRun] = React.useState(false);
  const [runningSim, setRunningSim] = React.useState(false);
  const lastRunConfigRef = React.useRef<ReturnType<typeof buildConfig> | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingPresets(true);
      try {
        const data = await fetchPresets();
        if (!cancelled) setPresets(data);
      } catch (error) {
        console.error("Failed to load presets:", error);
      } finally {
        if (!cancelled) setLoadingPresets(false);
      }
    })();
    (async () => {
      setLoadingAlgorithms(true);
      try {
        const data = await fetchAlgorithms();
        if (!cancelled) setAlgorithms(data);
      } catch (error) {
        console.error("Failed to load algorithms:", error);
      } finally {
        if (!cancelled) setLoadingAlgorithms(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Playback loop: advance currentTick at `speed` ticks/sec while playing
  React.useEffect(() => {
    if (!isPlaying || !result) return;
    const total = result.total_ticks;
    if (useSimStore.getState().currentTick >= total) {
      pause();
      return;
    }

    const intervalMs = Math.max(40, Math.round(1000 / speed));
    const timer = window.setInterval(() => {
      const state = useSimStore.getState();
      if (!state.isPlaying) return;
      if (state.currentTick >= total) {
        state.pause();
      } else {
        state.stepForward();
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, speed, result, pause, stepForward]);

  const moveStepUp = (processId: string, index: number) => {
    if (index > 0) reorderStep(processId, index, index - 1);
  };

  const moveStepDown = (processId: string, index: number) => {
    const process = processes.find((p) => p.id === processId);
    if (process && index < process.plan.length - 1) {
      reorderStep(processId, index, index + 1);
    }
  };

  const totalTicks = result?.total_ticks ?? maxTicks;

  const handlePlay = async () => {
    if (isStreaming || runningSim) return;
    if (result) {
      if (currentTick >= result.total_ticks) {
        setCurrentTick(0);
      }
      play();
      return;
    }
    setRunningSim(true);
    try {
      lastRunConfigRef.current = buildConfig();
      await runSimulation();
      if (useSimStore.getState().result) {
        play();
      }
    } finally {
      setRunningSim(false);
    }
  };

  // Spacebar = play/pause (ignored while typing).
  useSpacePlaybackShortcut(() => {
    if (isPlaying) pause();
    else void handlePlay();
  });

  const unorderedPlan =
    selectedAlgorithm === "conservative_2pl" ||
    (selectedAlgorithm === "havenders" && !params.havender_ascending_order);

  const handleSaveRun = async () => {
    if (!result || savingRun) return;
    setSavingRun(true);
    try {
      const entry = await saveRunToHistory(
        lastRunConfigRef.current ?? buildConfig(),
        result,
        metrics ?? undefined
      );
      toast.success(`Saved run #${entry.id} to history`);
    } catch {
      toast.error("Could not save run — is the backend running on :8000?");
    } finally {
      setSavingRun(false);
    }
  };

  const stoppedBadge: Record<string, string> = {
    completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
    deadlock: "bg-red-50 text-red-700 border-red-200",
    livelock: "bg-amber-50 text-amber-700 border-amber-200",
    max_ticks: "bg-slate-100 text-slate-700 border-slate-200",
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2.5">
      {/* Compact Workbench Action Bar */}
      <div className="flex-shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="leading-tight">
            <h1 className="font-editorial text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Concurrency &amp; Deadlock Prevention Lab
            </h1>
            <p className="hidden sm:block text-[11px] font-medium text-muted-foreground">
              Interactive Resource Allocation Graph &amp; Cycle Resolution
            </p>
          </div>
          {activePreset && (
            <span className="px-2.5 py-0.5 text-xs rounded-md bg-card border text-muted-foreground font-medium">
              Preset: {activePreset.name.replace(/_/g, " ")}
            </span>
          )}
          {result && (
            <span
              className={cn(
                "px-2.5 py-0.5 text-xs rounded-md border font-medium capitalize",
                stoppedBadge[result.stopped_reason] ?? stoppedBadge.max_ticks
              )}
            >
              {result.stopped_reason.replace(/_/g, " ")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {result && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSaveRun}
              disabled={savingRun}
              className="gap-1.5 bg-card"
            >
              <Save className="h-3.5 w-3.5" /> {savingRun ? "Saving…" : "Save"}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={clearResults}
            disabled={!result && !metrics && !isStreaming}
            className="bg-card"
          >
            Clear
          </Button>

          {isPlaying ? (
            <Button size="sm" onClick={pause} className="gap-1.5">
              <Pause className="h-3.5 w-3.5" /> Pause
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => void handlePlay()}
              disabled={isStreaming || runningSim || processes.length === 0}
              className="gap-1.5"
            >
              {runningSim ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {runningSim
                ? "Running…"
                : result
                ? currentTick >= totalTicks
                  ? "Replay"
                  : "Resume"
                : "Run Simulation"}
            </Button>
          )}
        </div>
      </div>

      {/* 3-Column OS Workbench: wide RAG graph center, balanced side panels */}
      <div className="lg:h-[calc(100vh-8.25rem)] lg:min-h-[580px] grid grid-cols-1 lg:grid-cols-[265px_minmax(0,1fr)_295px] xl:grid-cols-[285px_minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)] gap-3 lg:overflow-hidden">
        {/* LEFT COLUMN: Workload & Algorithm Config (3rd on mobile so Graph + Logs stay together first) */}
        <aside className="order-3 lg:order-1 min-h-[380px] lg:min-h-0 lg:overflow-hidden flex flex-col">
          <Card className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <Tabs defaultValue="workload" className="flex-1 min-h-0 flex flex-col">
              <CardHeader className="p-3 pb-2 border-b flex-shrink-0">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="workload">Workload</TabsTrigger>
                  <TabsTrigger value="algorithm">Algorithm</TabsTrigger>
                </TabsList>
              </CardHeader>

              <CardContent className="flex-1 min-h-0 p-0 overflow-hidden">
                <TabsContent value="workload" className="mt-0 h-full overflow-y-auto p-2.5 space-y-4 bg-slate-50/50">
                  <PresetDropdown
                    presets={presets}
                    loadingPresets={loadingPresets}
                    activePreset={activePreset}
                    onLoadPreset={loadPreset}
                    onClearPreset={clearPreset}
                  />

                  <Separator />

                  <ResourceForm
                    resources={resources}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={setSelectedNodeId}
                    addResource={addResource}
                    removeResource={removeResource}
                    updateResource={updateResource}
                    unorderedPlan={unorderedPlan}
                  />

                  <Separator />

                  <ProcessForm
                    processes={processes}
                    resources={resources}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={setSelectedNodeId}
                    addProcess={addProcess}
                    removeProcess={removeProcess}
                    updateProcess={updateProcess}
                    addStepToProcess={addStepToProcess}
                    removeStepFromProcess={removeStepFromProcess}
                    moveStepUp={moveStepUp}
                    moveStepDown={moveStepDown}
                    unorderedPlan={unorderedPlan}
                  />
                </TabsContent>

                <TabsContent value="algorithm" className="mt-0 h-full overflow-y-auto p-3.5">
                  <AlgorithmSelectorPanel
                    algorithms={algorithms}
                    loadingAlgorithms={loadingAlgorithms}
                    selectedAlgorithm={selectedAlgorithm}
                    processes={processes}
                    presets={presets}
                    activePreset={activePreset}
                    params={params}
                    maxTicks={maxTicks}
                    seed={seed}
                    setAlgorithm={setAlgorithm}
                    setParam={setParam}
                    setMaxTicks={setMaxTicks}
                    setSeed={setSeed}
                    onLoadPreset={loadPreset}
                  />
                </TabsContent>
              </CardContent>
            </Tabs>
          </Card>
        </aside>

        {/* CENTER COLUMN: Resource Allocation Graph */}
        <main className="order-1 lg:order-2 min-h-[360px] sm:min-h-[420px] lg:min-h-0 flex flex-col">
          <Card className="flex-1 min-h-0 flex flex-col overflow-hidden shadow-sm">
            <CardHeader className="px-3.5 py-2.5 border-b flex-shrink-0 bg-card">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Network className="h-4 w-4 text-primary" />
                  Resource Allocation Graph
                </CardTitle>
                <div className="flex items-center gap-2 text-xs">
                  {result ? (
                    <span className="font-mono px-2 py-0.5 rounded bg-muted text-foreground border">
                      Tick {currentTick} / {totalTicks}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {processes.length} processes · {resources.length} resources
                    </span>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="flex-1 min-h-0 p-0 flex flex-col">
              <ErrorBoundary fallbackTitle="Resource graph canvas">
                <SimulatorCanvas />
              </ErrorBoundary>
            </CardContent>

            {metrics && result && (
              <div className="border-t bg-muted/30 px-2.5 sm:px-4 py-2 grid grid-cols-3 sm:grid-cols-5 gap-2 text-center flex-shrink-0">
                <MetricMini label="Deadlocks" value={String(metrics.total_deadlocks)} alert={metrics.total_deadlocks > 0} />
                <MetricMini label="Aborts" value={String(metrics.total_aborts)} />
                <MetricMini label="Avg Wait" value={`${metrics.avg_waiting_time.toFixed(1)}t`} />
                <MetricMini label="Throughput" value={metrics.throughput.toFixed(2)} />
                <MetricMini label="Makespan" value={`${metrics.makespan}t`} />
              </div>
            )}
          </Card>
        </main>

        {/* RIGHT COLUMN: Playback & Event Log (2nd on mobile right below RAG graph) */}
        <aside className="order-2 lg:order-3 min-h-[360px] max-h-[460px] lg:max-h-none lg:min-h-0 lg:overflow-hidden flex flex-col gap-2">
          <PlaybackControls onPlay={() => void handlePlay()} className="flex-shrink-0" />

          <Card className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <Tabs defaultValue="logs" className="flex-1 min-h-0 flex flex-col">
              <CardHeader className="p-2.5 pb-2 border-b flex-shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="logs" className="gap-1.5 text-xs">
                      <List className="h-3.5 w-3.5" /> Event Log
                    </TabsTrigger>
                    <TabsTrigger value="status" className="gap-1.5 text-xs">
                      <Activity className="h-3.5 w-3.5" /> Process Status
                    </TabsTrigger>
                  </TabsList>
                </div>
              </CardHeader>

              <CardContent className="flex-1 min-h-0 p-2.5 overflow-hidden flex flex-col">
                <TabsContent value="logs" className="mt-0 flex-1 min-h-0 flex flex-col">
                  <LogPanel />
                </TabsContent>
                <TabsContent value="status" className="mt-0 flex-1 min-h-0 overflow-y-auto">
                  <ProcessStatusTable
                    processes={processes}
                    result={result}
                    currentTick={currentTick}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={setSelectedNodeId}
                  />
                </TabsContent>
              </CardContent>
            </Tabs>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function MetricMini({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div>
      <div className={cn("font-mono text-sm font-bold", alert ? "text-red-600" : "text-foreground")}>
        {value}
      </div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}

// Preset Dropdown Component
function PresetDropdown({
  presets,
  loadingPresets,
  activePreset,
  onLoadPreset,
  onClearPreset,
}: {
  presets: Preset[];
  loadingPresets: boolean;
  activePreset?: Preset;
  onLoadPreset: (preset: Preset) => void;
  onClearPreset: () => void;
}) {
  const [open, setOpen] = React.useState(false);

  return (
    <div className="relative">
      <Label className="block mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Workload Preset
      </Label>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full justify-between bg-background"
        onClick={() => setOpen((o) => !o)}
        disabled={loadingPresets}
      >
        <span className="truncate capitalize">
          {activePreset ? activePreset.name.replace(/_/g, " ") : "None (Custom Workload)"}
        </span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
      </Button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute left-0 right-0 z-50 mt-1 max-h-72 overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg">
            <button
              type="button"
              onClick={() => {
                onClearPreset();
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-start justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-xs outline-none hover:bg-accent focus:bg-accent",
                !activePreset && "bg-accent"
              )}
            >
              <div className="min-w-0">
                <div className="font-medium text-foreground">
                  None (Custom Workload)
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Run only with your configured processes &amp; resources
                </div>
              </div>
              {!activePreset && <Check className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />}
            </button>
            <Separator className="my-1" />
            {presets.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  onLoadPreset(preset);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-start justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-xs outline-none hover:bg-accent focus:bg-accent",
                  activePreset?.name === preset.name && "bg-accent"
                )}
              >
                <div className="min-w-0">
                  <div className="font-medium capitalize text-foreground flex items-center gap-1.5 flex-wrap">
                    <span>{preset.name.replace(/_/g, " ")}</span>
                    {preset.recommended_algorithm && (
                      <span className="normal-case font-medium text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                        Best for {preset.recommended_algorithm.replace(/_/g, " ")}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                    {preset.description}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-muted border">
                    {preset.processes.length}P·{preset.resources.length}R
                  </span>
                  {activePreset?.name === preset.name && <Check className="h-3.5 w-3.5 text-primary" />}
                </div>
              </button>
            ))}
            {loadingPresets && presets.length === 0 && (
              <div className="space-y-1.5 p-2" role="status" aria-label="Loading presets">
                <Skeleton className="h-7 w-full" />
                <Skeleton className="h-7 w-full" />
              </div>
            )}
            {presets.length === 0 && !loadingPresets && (
              <div className="px-2 py-2 text-xs text-muted-foreground">No presets available</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Resource Form Component
function ResourceForm({
  resources,
  selectedNodeId,
  onSelectNode,
  addResource,
  removeResource,
  updateResource,
  unorderedPlan = false,
}: {
  resources: Resource[];
  selectedNodeId?: string;
  onSelectNode: (id?: string) => void;
  addResource: () => void;
  removeResource: (id: string) => void;
  updateResource: (id: string, updates: Partial<Resource>) => void;
  unorderedPlan?: boolean;
}) {
  const roleTip = (
    key: string,
    node: React.ReactElement,
    side: "top" | "right" = "right",
    wrapperClassName?: string
  ) => {
    const role = WORKLOAD_FIELD_ROLES[key];
    if (!role) return node;
    return (
      <Tooltip
        side={side}
        wrapperClassName={wrapperClassName}
        content={<FieldRoleContent title={role.title} simulation={role.simulation} eventLog={role.eventLog} />}
      >
        {node}
      </Tooltip>
    );
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-200/90 bg-emerald-50/30 p-2">
      <div className="flex items-center justify-between pb-1.5 border-b border-emerald-200/70">
        {roleTip(
          "resourcesSection",
          <Label className="text-xs font-semibold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5 cursor-help decoration-dotted hover:text-emerald-700">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-600 text-white shadow-sm">
              <Database className="h-3 w-3" />
            </span>
            Resources ({resources.length})
          </Label>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={addResource}
          className="h-7 px-2 text-xs bg-white border-emerald-300 text-emerald-800 hover:bg-emerald-50"
        >
          <Plus className="h-3.5 w-3.5 mr-1" /> Add
        </Button>
      </div>

      {unorderedPlan && (
        <p className="text-[10.5px] text-emerald-800 bg-white/80 border border-emerald-200/80 rounded-md px-2 py-1 leading-snug">
          No resource priority/order required for this algorithm.
        </p>
      )}

      {resources.length === 0 ? (
        <div className="text-center py-5 text-muted-foreground border border-dashed border-emerald-300 rounded-lg bg-white/70 text-xs">
          No resources yet. Click Add to create one.
        </div>
      ) : (
        <div className="space-y-3">
          {resources.map((resource) => {
            const isSelected = selectedNodeId === resource.id;
            return (
              <div
                key={resource.id}
                onClick={() => onSelectNode(isSelected ? undefined : resource.id)}
                className={cn(
                  "p-2.5 rounded-xl bg-white border-2 border-l-4 space-y-2.5 transition-all cursor-pointer shadow-sm",
                  isSelected
                    ? "border-emerald-500 border-l-emerald-600 ring-2 ring-emerald-500/20 shadow-md"
                    : "border-emerald-200 border-l-emerald-500 hover:border-emerald-300 hover:shadow"
                )}
              >
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100" onClick={(e) => e.stopPropagation()}>
                  {roleTip(
                    "resourceId",
                    <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 shrink-0 cursor-help">
                      {resource.id}
                    </span>
                  )}
                  {roleTip(
                    "resourceName",
                    <Input
                      value={resource.name}
                      onChange={(e) => updateResource(resource.id, { name: e.target.value })}
                      className="h-7 text-xs w-full min-w-0 bg-white"
                      placeholder="Resource name"
                      aria-label={`Resource ${resource.id} name`}
                    />,
                    "top",
                    "flex-1 min-w-0"
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => removeResource(resource.id)}
                    className="h-7 w-7 text-muted-foreground hover:text-destructive shrink-0"
                    aria-label={`Remove resource ${resource.id}`}
                    title="Remove this resource and any plan steps referencing it"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="grid grid-cols-3 gap-2" onClick={(e) => e.stopPropagation()}>
                  <div>
                    {roleTip(
                      "resourceId",
                      <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                        ID
                      </Label>,
                      "top"
                    )}
                    <Input
                      value={resource.id}
                      onChange={(e) => updateResource(resource.id, { id: e.target.value })}
                      className="h-7 text-xs font-mono bg-white"
                      aria-label={`Resource ${resource.id} id`}
                    />
                  </div>
                  <div>
                    {roleTip(
                      "instances",
                      <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                        Instances
                      </Label>,
                      "top"
                    )}
                    <Input
                      type="number"
                      value={resource.instances}
                      onChange={(e) =>
                        updateResource(resource.id, {
                          instances: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      min={1}
                      max={10}
                      className="h-7 text-xs font-mono bg-white"
                      aria-label={`Resource ${resource.id} instances`}
                    />
                  </div>
                  <div>
                    {roleTip(
                      "order",
                      <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                        Order
                      </Label>,
                      "top"
                    )}
                    <Input
                      type="number"
                      value={resource.order}
                      onChange={(e) =>
                        updateResource(resource.id, { order: Number(e.target.value) || 0 })
                      }
                      min={0}
                      className="h-7 text-xs font-mono bg-white"
                      aria-label={`Resource ${resource.id} order`}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Process Form Component
function ProcessForm({
  processes,
  resources,
  selectedNodeId,
  onSelectNode,
  addProcess,
  removeProcess,
  updateProcess,
  addStepToProcess,
  removeStepFromProcess,
  moveStepUp,
  moveStepDown,
  unorderedPlan = false,
}: {
  processes: Process[];
  resources: Resource[];
  selectedNodeId?: string;
  onSelectNode: (id?: string) => void;
  addProcess: () => void;
  removeProcess: (id: string) => void;
  updateProcess: (id: string, updates: Partial<Process>) => void;
  addStepToProcess: (processId: string, step?: Partial<Step>) => void;
  removeStepFromProcess: (processId: string, stepIndex: number) => void;
  moveStepUp: (processId: string, index: number) => void;
  moveStepDown: (processId: string, index: number) => void;
  unorderedPlan?: boolean;
}) {
  const [expandedProcesses, setExpandedProcesses] = React.useState<Set<string>>(
    () => new Set(processes.slice(0, 2).map((p) => p.id))
  );

  const toggleProcess = (id: string) => {
    setExpandedProcesses((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-blue-200/90 bg-blue-50/30 p-2">
      <div className="flex items-center justify-between pb-1.5 border-b border-blue-200/70">
        <Tooltip
          side="right"
          content={
            <FieldRoleContent
              title={WORKLOAD_FIELD_ROLES.processesSection.title}
              simulation={WORKLOAD_FIELD_ROLES.processesSection.simulation}
              eventLog={WORKLOAD_FIELD_ROLES.processesSection.eventLog}
            />
          }
        >
          <Label className="text-xs font-semibold uppercase tracking-wider text-blue-900 flex items-center gap-1.5 cursor-help hover:text-blue-700">
            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-blue-600 text-white shadow-sm">
              <Cpu className="h-3 w-3" />
            </span>
            Processes ({processes.length})
          </Label>
        </Tooltip>
        <Button
          variant="outline"
          size="sm"
          onClick={addProcess}
          className="h-7 px-2 text-xs bg-white border-blue-300 text-blue-800 hover:bg-blue-50"
        >
          <Plus className="h-3.5 w-3.5 mr-1" /> Add
        </Button>
      </div>

      {processes.length === 0 ? (
        <div className="text-center py-5 text-muted-foreground border border-dashed border-blue-300 rounded-lg bg-white/70 text-xs">
          No processes yet. Click Add to create one.
        </div>
      ) : (
        <div className="space-y-3">
          {processes.map((process) => {
            const isExpanded = expandedProcesses.has(process.id) || selectedNodeId === process.id;
            const isSelected = selectedNodeId === process.id;
            return (
              <ProcessCard
                key={process.id}
                process={process}
                resources={resources}
                isExpanded={isExpanded}
                isSelected={isSelected}
                onSelect={() => onSelectNode(isSelected ? undefined : process.id)}
                onToggle={() => toggleProcess(process.id)}
                onUpdate={updateProcess}
                onRemove={removeProcess}
                onAddStep={addStepToProcess}
                onRemoveStep={removeStepFromProcess}
                onMoveStepUp={moveStepUp}
                onMoveStepDown={moveStepDown}
                unorderedPlan={unorderedPlan}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function ProcessCard({
  process,
  resources,
  isExpanded,
  isSelected,
  onSelect,
  onToggle,
  onUpdate,
  onRemove,
  onAddStep,
  onRemoveStep,
  onMoveStepUp,
  onMoveStepDown,
  unorderedPlan = false,
}: {
  process: Process;
  resources: Resource[];
  isExpanded: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onUpdate: (id: string, updates: Partial<Process>) => void;
  onRemove: (id: string) => void;
  onAddStep: (processId: string, step?: Partial<Step>) => void;
  onRemoveStep: (processId: string, stepIndex: number) => void;
  onMoveStepUp: (processId: string, index: number) => void;
  onMoveStepDown: (processId: string, index: number) => void;
  unorderedPlan?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl bg-white border-2 border-l-4 overflow-hidden transition-all shadow-sm",
        isSelected
          ? "border-blue-500 border-l-blue-600 ring-2 ring-blue-500/20 shadow-md"
          : "border-blue-200 border-l-blue-500 hover:border-blue-300 hover:shadow"
      )}
    >
      {/* Header Row */}
      <div
        onClick={onSelect}
        className={cn(
          "flex items-center gap-2 px-2.5 py-2 cursor-pointer transition-colors",
          isExpanded ? "bg-blue-50/70 border-b border-blue-100" : "bg-white hover:bg-blue-50/40"
        )}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className="h-6 w-6 flex items-center justify-center rounded hover:bg-blue-100 text-blue-700 shrink-0"
          aria-label={isExpanded ? `Collapse ${process.name}` : `Expand ${process.name}`}
        >
          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>

        <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-blue-100/80 border border-blue-200 text-blue-800 shrink-0">
          {process.id}
        </span>

        <span className="text-xs font-medium text-foreground truncate flex-1 min-w-0">
          {process.name}
        </span>

        <span className="text-[11px] font-mono text-muted-foreground shrink-0">
          {process.plan.length} {process.plan.length === 1 ? "step" : "steps"}
        </span>

        <Button
          variant="ghost"
          size="icon"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(process.id);
          }}
          className="h-6 w-6 text-muted-foreground hover:text-destructive shrink-0"
          aria-label={`Remove process ${process.id}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      {isExpanded && (
        <div className="p-2 space-y-2.5">
          {/* Process Attributes */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Tooltip
                side="top"
                content={
                  <FieldRoleContent
                    title={WORKLOAD_FIELD_ROLES.processName.title}
                    simulation={WORKLOAD_FIELD_ROLES.processName.simulation}
                    eventLog={WORKLOAD_FIELD_ROLES.processName.eventLog}
                  />
                }
              >
                <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                  Name
                </Label>
              </Tooltip>
              <Input
                value={process.name}
                onChange={(e) => onUpdate(process.id, { name: e.target.value })}
                className="h-7 text-xs bg-white"
              />
            </div>
            <div>
              <Tooltip
                side="top"
                content={
                  <FieldRoleContent
                    title={WORKLOAD_FIELD_ROLES.processId.title}
                    simulation={WORKLOAD_FIELD_ROLES.processId.simulation}
                    eventLog={WORKLOAD_FIELD_ROLES.processId.eventLog}
                  />
                }
              >
                <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                  ID
                </Label>
              </Tooltip>
              <Input
                value={process.id}
                onChange={(e) => onUpdate(process.id, { id: e.target.value })}
                className="h-7 text-xs font-mono bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <Tooltip
                side="top"
                content={
                  <FieldRoleContent
                    title={WORKLOAD_FIELD_ROLES.priority.title}
                    simulation={WORKLOAD_FIELD_ROLES.priority.simulation}
                    eventLog={WORKLOAD_FIELD_ROLES.priority.eventLog}
                  />
                }
              >
                <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                  Priority
                </Label>
              </Tooltip>
              <Input
                type="number"
                value={process.priority}
                onChange={(e) => onUpdate(process.id, { priority: Number(e.target.value) || 0 })}
                min={0}
                className="h-7 text-xs font-mono bg-white"
              />
            </div>
            <div>
              <Tooltip
                side="top"
                content={
                  <FieldRoleContent
                    title={WORKLOAD_FIELD_ROLES.timestamp.title}
                    simulation={WORKLOAD_FIELD_ROLES.timestamp.simulation}
                    eventLog={WORKLOAD_FIELD_ROLES.timestamp.eventLog}
                  />
                }
              >
                <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                  Timestamp
                </Label>
              </Tooltip>
              <Input
                type="number"
                value={process.timestamp}
                onChange={(e) => onUpdate(process.id, { timestamp: Number(e.target.value) || 0 })}
                min={0}
                className="h-7 text-xs font-mono bg-white"
              />
            </div>
            <div>
              <Tooltip
                side="top"
                content={
                  <FieldRoleContent
                    title={WORKLOAD_FIELD_ROLES.arrival.title}
                    simulation={WORKLOAD_FIELD_ROLES.arrival.simulation}
                    eventLog={WORKLOAD_FIELD_ROLES.arrival.eventLog}
                  />
                }
              >
                <Label className="text-[10px] text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                  Arrival
                </Label>
              </Tooltip>
              <Input
                type="number"
                value={process.arrival_tick}
                onChange={(e) => onUpdate(process.id, { arrival_tick: Number(e.target.value) || 0 })}
                min={0}
                className="h-7 text-xs font-mono bg-white"
              />
            </div>
          </div>

          {/* Resource Request Plan */}
          <div className="space-y-1.5 pt-1 border-t">
            <div className="flex items-center justify-between">
              <Tooltip
                side="right"
                content={
                  <FieldRoleContent
                    title={WORKLOAD_FIELD_ROLES.requestPlan.title}
                    simulation={WORKLOAD_FIELD_ROLES.requestPlan.simulation}
                    eventLog={WORKLOAD_FIELD_ROLES.requestPlan.eventLog}
                  />
                }
              >
                <span className="text-[11px] font-medium text-muted-foreground cursor-help underline decoration-dotted underline-offset-2 hover:text-foreground">
                  Resource Request Plan
                </span>
              </Tooltip>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px] text-primary"
                onClick={() => onAddStep(process.id)}
                disabled={resources.length === 0}
              >
                <Plus className="h-3 w-3 mr-1" /> Add Step
              </Button>
            </div>

            {unorderedPlan && process.plan.length > 0 && (
              <p className="text-[10.5px] text-blue-800 bg-blue-50/70 border border-blue-200/80 rounded-md px-2 py-1 leading-snug">
                Unordered set — all planned resources have equal priority.
              </p>
            )}

            {process.plan.length === 0 ? (
              <div className="text-center py-2.5 text-muted-foreground border border-dashed rounded bg-white text-xs">
                No resource requests in plan
              </div>
            ) : (
              <div className="space-y-1.5">
                {process.plan.map((step, sIndex) => (
                  <StepRow
                    key={`${process.id}-${sIndex}`}
                    step={step}
                    index={sIndex}
                    totalSteps={process.plan.length}
                    resources={resources}
                    unordered={unorderedPlan}
                    onUpdate={(updates) => {
                      const newPlan = [...process.plan];
                      newPlan[sIndex] = { ...newPlan[sIndex], ...updates };
                      onUpdate(process.id, { plan: newPlan });
                    }}
                    onRemove={() => onRemoveStep(process.id, sIndex)}
                    onMoveUp={() => onMoveStepUp(process.id, sIndex)}
                    onMoveDown={() => onMoveStepDown(process.id, sIndex)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StepRow({
  step,
  index,
  totalSteps,
  resources,
  unordered = false,
  onUpdate,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  step: Step;
  index: number;
  totalSteps: number;
  resources: Resource[];
  unordered?: boolean;
  onUpdate: (updates: Partial<Step>) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const selectedResource = resources.find((r) => r.id === step.resource_id);
  const fullResourceLabel = selectedResource
    ? `${selectedResource.name} (${selectedResource.id})`
    : step.resource_id;

  return (
    <div className="p-2 bg-white rounded-md border border-slate-200 space-y-1.5 overflow-hidden">
      {/* Row 1: Step marker (unordered dot or numbered priority) + full-width resource selector */}
      <div className="flex items-start gap-1.5 min-w-0">
        <span
          className="font-mono text-[10.5px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5 shrink-0 mt-0.5"
          title={unordered ? "No step priority (unordered set)" : `Step ${index + 1}`}
        >
          {unordered ? "•" : `${index + 1}.`}
        </span>

        <div className="flex-1 min-w-0 space-y-1">
          <Tooltip
            side="top"
            wrapperClassName="block w-full"
            content={
              <FieldRoleContent
                title={WORKLOAD_FIELD_ROLES.stepResource.title}
                simulation={WORKLOAD_FIELD_ROLES.stepResource.simulation}
                eventLog={WORKLOAD_FIELD_ROLES.stepResource.eventLog}
              />
            }
          >
            <select
              value={step.resource_id}
              onChange={(e) => onUpdate({ resource_id: e.target.value })}
              aria-label={`Step ${index + 1} resource`}
              className="w-full min-w-0 h-7 rounded border border-input bg-background px-1.5 text-xs"
            >
              {resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.id})
                </option>
              ))}
            </select>
          </Tooltip>
          <p className="text-[11px] font-medium text-emerald-800 whitespace-normal break-words leading-snug">
            Takes: {fullResourceLabel}
          </p>
        </div>
      </div>

      {/* Row 2: Hold ticks + organized reorder/delete controls */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
        <Tooltip
          side="top"
          content={
            <FieldRoleContent
              title={WORKLOAD_FIELD_ROLES.holdTicks.title}
              simulation={WORKLOAD_FIELD_ROLES.holdTicks.simulation}
              eventLog={WORKLOAD_FIELD_ROLES.holdTicks.eventLog}
            />
          }
        >
          <div className="flex items-center gap-1 shrink-0 cursor-help">
            <span className="text-[10.5px] text-muted-foreground">Hold</span>
            <Input
              type="number"
              value={step.hold_ticks}
              onChange={(e) => onUpdate({ hold_ticks: Math.max(1, Number(e.target.value) || 1) })}
              min={1}
              className="w-11 h-6 text-xs font-mono px-1 text-center"
              aria-label={`Step ${index + 1} hold ticks`}
            />
            <span className="text-[10px] font-semibold text-muted-foreground underline decoration-dotted underline-offset-2">
              t
            </span>
          </div>
        </Tooltip>

        <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
          {!unordered && (
            <>
              <button
                type="button"
                onClick={onMoveUp}
                disabled={index === 0}
                className="h-6 w-6 flex items-center justify-center border-r border-slate-200 text-muted-foreground hover:bg-slate-100 hover:text-foreground disabled:opacity-30"
                aria-label="Move step up"
                title="Move step up"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={index === totalSteps - 1}
                className="h-6 w-6 flex items-center justify-center border-r border-slate-200 text-muted-foreground hover:bg-slate-100 hover:text-foreground disabled:opacity-30"
                aria-label="Move step down"
                title="Move step down"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onRemove}
            className="h-6 w-6 flex items-center justify-center text-muted-foreground hover:bg-red-50 hover:text-destructive"
            aria-label="Remove step"
            title="Delete step"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

// Algorithm Selector Panel
function AlgorithmSelectorPanel({
  algorithms,
  loadingAlgorithms,
  selectedAlgorithm,
  processes,
  presets,
  activePreset,
  params,
  maxTicks,
  seed,
  setAlgorithm,
  setParam,
  setMaxTicks,
  setSeed,
  onLoadPreset,
}: {
  algorithms: AlgorithmInfo[];
  loadingAlgorithms?: boolean;
  selectedAlgorithm: AlgorithmName;
  processes: Process[];
  presets: Preset[];
  activePreset?: Preset;
  params: SimulationParams;
  maxTicks: number;
  seed?: number;
  setAlgorithm: (algorithm: AlgorithmName) => void;
  setParam: <K extends keyof SimulationParams>(key: K, value: SimulationParams[K]) => void;
  setMaxTicks: (ticks: number) => void;
  setSeed: (seed?: number) => void;
  onLoadPreset: (preset: Preset) => void;
}) {
  const currentAlgo = algorithms.find((a) => a.name === selectedAlgorithm);
  const bestPreset = presets.find((p) => p.recommended_algorithm === selectedAlgorithm);

  const algorithmOptions =
    algorithms.length > 0
      ? algorithms.map((a) => ({
          name: a.name as AlgorithmName,
          label: a.name.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        }))
      : FALLBACK_ALGORITHMS;

  const algorithmDescriptions: Record<AlgorithmName, string> = {
    wait_die:
      "Non-preemptive timestamp-based prevention. Older processes wait; younger processes abort (die) instead of waiting.",
    wound_wait:
      "Preemptive timestamp-based prevention. Older processes wound (preempt) younger ones; younger processes wait.",
    no_wait:
      "If a resource is not immediately available, the process aborts immediately. Never waits while holding resources.",
    conservative_2pl:
      "Process acquires ALL resources of its plan up front, atomically. If any is busy, it waits holding nothing.",
    hierarchical:
      "Resources have a global order number. Processes must request resources in strictly increasing order.",
    havenders:
      "Hybrid approach combining three toggleable rules: Request all at once, Release on deny, and Ascending order.",
    timeout_based:
      "A process waiting for a resource beyond the timeout threshold aborts, releases held resources, and restarts.",
    randomized_backoff:
      "On conflict, process releases everything and retries after a random delay using a seeded RNG.",
    resource_preemption:
      "Higher-priority requester forcibly takes a resource from a lower-priority holder. Optional aging prevents starvation.",
  };

  const algorithmParams: Record<
    AlgorithmName,
    Array<{
      key: keyof SimulationParams;
      label: string;
      type: "number" | "checkbox" | "priorities";
      min?: number;
      max?: number;
      description?: string;
    }>
  > = {
    wait_die: [],
    wound_wait: [],
    no_wait: [],
    conservative_2pl: [],
    hierarchical: [],
    havenders: [
      {
        key: "havender_request_all",
        label: "Request All at Once",
        type: "checkbox",
        description: "Verify all planned resources are free on first request; otherwise wait holding nothing.",
      },
      {
        key: "havender_release_on_deny",
        label: "Release on Deny",
        type: "checkbox",
        description: "Abort on conflict so held resources are immediately released.",
      },
      {
        key: "havender_ascending_order",
        label: "Ascending Order",
        type: "checkbox",
        description: "Resources must be requested in strictly increasing order.",
      },
    ],
    timeout_based: [
      {
        key: "timeout",
        label: "Timeout (ticks)",
        type: "number",
        min: 0,
        max: 100,
        description: "Ticks before a waiting process aborts.",
      },
    ],
    randomized_backoff: [
      {
        key: "backoff_min",
        label: "Backoff Min (ticks)",
        type: "number",
        min: 0,
        max: 50,
      },
      {
        key: "backoff_max",
        label: "Backoff Max (ticks)",
        type: "number",
        min: 0,
        max: 50,
      },
    ],
    resource_preemption: [
      {
        key: "aging_enabled",
        label: "Enable Aging",
        type: "checkbox",
        description: "Waiting processes gain +1 effective priority per tick after threshold.",
      },
      {
        key: "aging_threshold",
        label: "Aging Threshold (ticks)",
        type: "number",
        min: 0,
        max: 100,
      },
      {
        key: "priorities",
        label: "Process Priority Overrides",
        type: "priorities",
        description: "Higher value = higher priority.",
      },
    ],
  };

  const paramsConfig = algorithmParams[selectedAlgorithm] || [];

  if (loadingAlgorithms && algorithms.length === 0) {
    return (
      <div className="space-y-3" role="status" aria-label="Loading algorithms">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="algorithm-select" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Prevention Algorithm
        </Label>
        <select
          id="algorithm-select"
          value={selectedAlgorithm}
          onChange={(e) => setAlgorithm(e.target.value as AlgorithmName)}
          className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {algorithmOptions.map((algo) => (
            <option key={algo.name} value={algo.name}>
              {algo.label}
            </option>
          ))}
        </select>
      </div>

      <div className="p-3 bg-slate-50 rounded-lg border space-y-2">
        <div className="flex items-start gap-2">
          <Info className="h-4 w-4 text-primary mt-0.5 shrink-0" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            {algorithmDescriptions[selectedAlgorithm] || currentAlgo?.description}
          </p>
        </div>
        {currentAlgo?.breaks_coffman_condition && (
          <div className="flex items-center gap-1.5 pt-1">
            <span className="text-[11px] text-muted-foreground">Breaks:</span>
            <span className="px-2 py-0.5 text-[11px] font-medium bg-primary/10 text-primary border border-primary/20 rounded">
              {currentAlgo.breaks_coffman_condition}
            </span>
          </div>
        )}
      </div>

      {bestPreset && (
        <div className="p-2.5 rounded-lg border border-primary/20 bg-primary/5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-primary">
              Tailored workload available
            </div>
            <div className="text-[11px] text-muted-foreground truncate capitalize">
              {bestPreset.name.replace(/_/g, " ")} ({bestPreset.processes.length}P · {bestPreset.resources.length}R)
            </div>
          </div>
          <Button
            type="button"
            variant={activePreset?.name === bestPreset.name ? "secondary" : "default"}
            size="sm"
            className="h-7 px-2.5 text-[11px] shrink-0"
            onClick={() => onLoadPreset(bestPreset)}
          >
            {activePreset?.name === bestPreset.name ? "Loaded" : "Load Best"}
          </Button>
        </div>
      )}

      {paramsConfig.length > 0 && (
        <div className="space-y-3 pt-2 border-t">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Algorithm Parameters
          </Label>
          <div className="space-y-3">
            {paramsConfig.map((param) => (
              <ParamInput
                key={param.key}
                param={param}
                processes={processes}
                value={params[param.key]}
                onChange={(value) => setParam(param.key, value)}
              />
            ))}
          </div>
        </div>
      )}

      <Separator />

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <TooltipLabel htmlFor="maxTicks" description={getTooltip("maxTicks")} showIcon={true}>
            <Clock3 className="h-3.5 w-3.5 mr-1.5" /> Max Ticks
          </TooltipLabel>
          <Input
            id="maxTicks"
            type="number"
            value={maxTicks}
            onChange={(e) => setMaxTicks(Math.max(1, Number(e.target.value) || 1))}
            min={1}
            max={10000}
            className="h-8 text-xs font-mono"
          />
        </div>
        <div className="space-y-1.5">
          <TooltipLabel htmlFor="seed" description={getTooltip("seed")} showIcon={true}>
            Random Seed
          </TooltipLabel>
          <Input
            id="seed"
            type="number"
            value={seed ?? ""}
            onChange={(e) => setSeed(e.target.value ? Number(e.target.value) : undefined)}
            placeholder="Optional"
            className="h-8 text-xs font-mono"
          />
        </div>
      </div>
    </div>
  );
}

function ParamInput({
  param,
  processes,
  value,
  onChange,
}: {
  param: {
    key: string;
    label: string;
    type: "number" | "checkbox" | "priorities";
    min?: number;
    max?: number;
    description?: string;
  };
  processes: Process[];
  value: any;
  onChange: (value: any) => void;
}) {
  if (param.type === "checkbox") {
    return (
      <label className="flex items-start gap-2 cursor-pointer p-2 rounded-md border bg-white hover:bg-slate-50">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
        />
        <div className="flex-1 min-w-0">
          <TooltipLabel description={param.description} showIcon={false}>
            {param.label}
          </TooltipLabel>
        </div>
      </label>
    );
  }

  if (param.type === "number") {
    return (
      <div className="space-y-1">
        <TooltipLabel htmlFor={param.key} description={param.description} showIcon={true}>
          {param.label}
        </TooltipLabel>
        <Input
          id={param.key}
          type="number"
          value={value ?? 0}
          onChange={(e) => onChange(Math.max(param.min ?? 0, Number(e.target.value) || 0))}
          min={param.min}
          max={param.max}
          className="h-8 text-xs font-mono"
        />
      </div>
    );
  }

  if (param.type === "priorities") {
    const map = (typeof value === "object" && value !== null ? value : {}) as Record<string, number>;
    return (
      <div className="space-y-1.5">
        <TooltipLabel description={param.description} showIcon={true}>
          {param.label}
        </TooltipLabel>
        <div className="space-y-1.5 p-2 rounded-md border bg-slate-50">
          {processes.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono text-foreground truncate">
                {p.name} ({p.id})
              </span>
              <Input
                type="number"
                value={map[p.id] ?? p.priority}
                onChange={(e) =>
                  onChange({
                    ...map,
                    [p.id]: Number(e.target.value) || 0,
                  })
                }
                className="w-20 h-7 text-xs font-mono bg-white"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return null;
}

// Process Status Table (Right Panel tab)
function ProcessStatusTable({
  processes,
  result,
  currentTick,
  selectedNodeId,
  onSelectNode,
}: {
  processes: Process[];
  result?: SimulationResult;
  currentTick: number;
  selectedNodeId?: string;
  onSelectNode: (id?: string) => void;
}) {
  if (!result) {
    return (
      <div className="h-full flex items-center justify-center p-6 text-center text-muted-foreground">
        <p className="text-xs">Run a simulation to inspect per-process telemetry.</p>
      </div>
    );
  }

  const snapshot =
    result.snapshots?.find((s) => s.tick === currentTick) ??
    [...(result.snapshots ?? [])].reverse().find((s) => s.tick <= currentTick);

  // Compute live per-tick counters up to currentTick
  const counters: Record<
    string,
    { status: string; aborts: number; waits: number; grants: number; finishedTick?: number }
  > = {};
  for (const p of processes) {
    counters[p.id] = { status: "arrived", aborts: 0, waits: 0, grants: 0 };
  }
  for (const log of result.logs ?? []) {
    if (log.tick > currentTick || !log.process_id) continue;
    const c = counters[log.process_id] ?? { status: "arrived", aborts: 0, waits: 0, grants: 0 };
    if (log.type === "GRANT") {
      c.grants += 1;
      c.status = "holding";
    } else if (log.type === "WAIT") {
      c.waits += 1;
      c.status = "waiting";
    } else if (log.type === "ABORT") {
      c.aborts += 1;
      c.status = "aborted";
    } else if (log.type === "PREEMPT") {
      c.grants += 1;
      c.status = "holding";
    } else if (log.type === "RESTART" || log.type === "REQUEST") {
      if (c.status !== "finished") c.status = "running";
    } else if (log.type === "FINISH") {
      c.status = "finished";
      c.finishedTick = log.tick;
    }
    counters[log.process_id] = c;
  }

  // Overlay snapshot edge state
  const heldByProc: Record<string, string[]> = {};
  for (const he of snapshot?.hold_edges ?? []) {
    heldByProc[he.to] = [...(heldByProc[he.to] ?? []), he.from];
    if (counters[he.to]) counters[he.to].status = "holding";
  }
  const waitingForProc: Record<string, string> = {};
  for (const re of snapshot?.request_edges ?? []) {
    waitingForProc[re.from] = re.to;
    if (counters[re.from]) counters[re.from].status = "waiting";
  }

  const badgeStyle: Record<string, string> = {
    holding: "bg-emerald-50 text-emerald-700 border-emerald-200",
    running: "bg-blue-50 text-blue-700 border-blue-200",
    waiting: "bg-amber-50 text-amber-700 border-amber-200",
    aborted: "bg-red-50 text-red-700 border-red-200",
    finished: "bg-indigo-50 text-indigo-700 border-indigo-200",
    arrived: "bg-slate-100 text-slate-600 border-slate-200",
  };

  return (
    <div className="space-y-2">
      {processes.map((process) => {
        const c = counters[process.id] ?? { status: "arrived", aborts: 0, waits: 0, grants: 0 };
        const held = heldByProc[process.id] ?? [];
        const waitingFor = waitingForProc[process.id];
        const isSelected = selectedNodeId === process.id;

        return (
          <button
            key={process.id}
            type="button"
            onClick={() => onSelectNode(isSelected ? undefined : process.id)}
            className={cn(
              "w-full text-left border rounded-lg bg-white p-2.5 space-y-2 transition-all",
              isSelected ? "border-primary ring-2 ring-primary/20" : "hover:border-slate-300"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 border">
                  {process.id}
                </span>
                <span className="text-xs font-semibold text-foreground truncate">
                  {process.name}
                </span>
              </div>
              <span
                className={cn(
                  "px-2 py-0.5 text-[10px] rounded border font-semibold capitalize shrink-0",
                  badgeStyle[c.status] ?? badgeStyle.arrived
                )}
              >
                {c.status}
              </span>
            </div>

            {(held.length > 0 || waitingFor) && (
              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                {held.map((rid) => (
                  <span key={rid} className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                    holds {rid}
                  </span>
                ))}
                {waitingFor && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                    waits {waitingFor}
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5 text-[11px] pt-1 border-t">
              <div>
                <span className="text-muted-foreground">Aborts: </span>
                <span className="font-mono font-semibold">{c.aborts}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Waits: </span>
                <span className="font-mono font-semibold">{c.waits}</span>
              </div>
              <div>
                <span className="text-muted-foreground">Done: </span>
                <span className="font-mono font-semibold">{c.finishedTick ?? "—"}</span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
