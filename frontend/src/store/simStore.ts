import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "sonner";
import {
  runSimulation as apiRunSimulation,
  runComparison as apiRunComparison,
  optimizeParameters as apiOptimizeParameters,
} from "../api/client";
import type {
  Process,
  Resource,
  AlgorithmName,
  SimulationParams,
  SimulationConfig,
  SimulationResult,
  RunMetrics,
  CompareResult,
  OptimizeParamsResponse,
  LogEntry,
  Preset,
  Step,
  Snapshot,
  ProcessStats,
} from "../api/client";

// Default simulation parameters
const defaultParams: SimulationParams = {
  timeout: 5,
  backoff_min: 1,
  backoff_max: 5,
  priorities: {},
  aging_enabled: false,
  aging_threshold: 10,
  havender_request_all: false,
  havender_release_on_deny: false,
  havender_ascending_order: false,
};

interface SimState {
  // Configuration
  processes: Process[];
  resources: Resource[];
  selectedAlgorithm: AlgorithmName;
  params: SimulationParams;
  maxTicks: number;
  seed?: number;

  // Results
  result?: SimulationResult;
  metrics?: RunMetrics;
  compareResults?: CompareResult;
  optimizedParams?: OptimizeParamsResponse;

  // Live streaming & selection
  liveSnapshot?: Snapshot | null;
  liveLogs: LogEntry[];
  isStreaming: boolean;
  selectedNodeId?: string;

  // Playback state
  currentTick: number;
  isPlaying: boolean;
  speed: number; // ticks per second

  // UI state
  activePreset?: Preset;
  view: "simulator" | "compare" | "parameters" | "learn";
  sidebarOpen: boolean;

  // Actions - Processes
  addProcess: (process?: Partial<Process>) => void;
  removeProcess: (id: string) => void;
  updateProcess: (id: string, updates: Partial<Process>) => void;
  addStepToProcess: (processId: string, step?: Partial<Step>) => void;
  removeStepFromProcess: (processId: string, stepIndex: number) => void;
  reorderStep: (processId: string, fromIndex: number, toIndex: number) => void;

  // Actions - Resources
  addResource: (resource?: Partial<Resource>) => void;
  removeResource: (id: string) => void;
  updateResource: (id: string, updates: Partial<Resource>) => void;

  // Actions - Algorithm & Params
  setAlgorithm: (algorithm: AlgorithmName) => void;
  setParam: <K extends keyof SimulationParams>(key: K, value: SimulationParams[K]) => void;
  setParams: (params: Partial<SimulationParams>) => void;
  setMaxTicks: (ticks: number) => void;
  setSeed: (seed?: number) => void;

  // Actions - Presets
  loadPreset: (preset: Preset) => void;
  clearPreset: () => void;

  // Actions - Simulation
  setSimulationResult: (result: SimulationResult, metrics: RunMetrics) => void;
  setCompareResults: (results: CompareResult) => void;
  setOptimizedParams: (optimized?: OptimizeParamsResponse) => void;
  clearResults: () => void;
  setLiveSnapshot: (snapshot: Snapshot | null) => void;
  appendLiveLogs: (logs: LogEntry[]) => void;
  clearLiveLogs: () => void;
  setIsStreaming: (streaming: boolean) => void;
  setSelectedNodeId: (id?: string) => void;

  // Actions - Playback
  setCurrentTick: (tick: number) => void;
  play: () => void;
  pause: () => void;
  stepForward: () => void;
  stepBackward: () => void;
  resetPlayback: () => void;
  setSpeed: (speed: number) => void;

  // Actions - UI
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setView: (view: "simulator" | "compare" | "parameters" | "learn") => void;

  // Actions - Simulation
  runSimulation: () => Promise<void>;
  runCompare: (algorithms: AlgorithmName[]) => Promise<void>;
  optimizeParams: () => Promise<void>;
  applyRecommendedParams: (algorithm: AlgorithmName, recommended: Record<string, unknown>) => void;

  // Helpers
  buildConfig: () => SimulationConfig;
  getSnapshotAtTick: (tick: number) => Snapshot | undefined;
  getProcessStatsAtTick: (tick: number) => Record<string, ProcessStats>;
}

let processCounter = 0;
let resourceCounter = 0;

// Generated ids must never collide with ids already in the workload
// (seeded defaults p1/p2/r1, or whatever a loaded preset contains) —
// the backend rejects duplicate ids outright.
const generateProcessId = (existing: Process[]) => {
  let id: string;
  do {
    id = `p${++processCounter}`;
  } while (existing.some((p) => p.id === id));
  return id;
};
const generateResourceId = (existing: Resource[]) => {
  let id: string;
  do {
    id = `r${++resourceCounter}`;
  } while (existing.some((r) => r.id === id));
  return id;
};

export const useSimStore = create<SimState>()(
  persist(
    (set, get) => ({
      // Initial state
      processes: [
        {
          id: "p1",
          name: "Process 1",
          priority: 0,
          timestamp: 1,
          arrival_tick: 0,
          plan: [{ resource_id: "r1", hold_ticks: 3 }],
        },
        {
          id: "p2",
          name: "Process 2",
          priority: 0,
          timestamp: 2,
          arrival_tick: 0,
          plan: [{ resource_id: "r1", hold_ticks: 3 }],
        },
      ],
      resources: [
        { id: "r1", name: "Resource 1", instances: 1, order: 1 },
      ],
      selectedAlgorithm: "wait_die",
      params: defaultParams,
      maxTicks: 500,
      seed: 42,
      result: undefined,
      metrics: undefined,
      compareResults: undefined,
      optimizedParams: undefined,
      liveSnapshot: null,
      liveLogs: [],
      isStreaming: false,
      selectedNodeId: undefined,
      currentTick: 0,
      isPlaying: false,
      speed: 5,
      activePreset: undefined,
      view: "simulator",
      sidebarOpen: true,

      // Process actions
      addProcess: (process) => set((state) => {
        const id = generateProcessId(state.processes);
        const defaultRes = state.resources[0]?.id;
        return {
          processes: [
            ...state.processes,
            {
              id,
              name: process?.name ?? `Process ${state.processes.length + 1}`,
              priority: process?.priority ?? 0,
              timestamp: process?.timestamp ?? state.processes.length + 1,
              arrival_tick: process?.arrival_tick ?? 0,
              plan: process?.plan ?? (defaultRes ? [] : []),
            },
          ],
          compareResults: undefined,
          optimizedParams: undefined,
        };
      }),

      removeProcess: (id) => set((state) => ({
        processes: state.processes.filter((p) => p.id !== id),
        selectedNodeId: state.selectedNodeId === id ? undefined : state.selectedNodeId,
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      updateProcess: (id, updates) => set((state) => {
        const nextId = updates.id?.trim();
        return {
          processes: state.processes.map((p) =>
            p.id === id ? { ...p, ...updates, id: nextId !== undefined && nextId !== "" ? nextId : p.id } : p
          ),
          selectedNodeId: state.selectedNodeId === id && nextId ? nextId : state.selectedNodeId,
          compareResults: undefined,
          optimizedParams: undefined,
        };
      }),

      addStepToProcess: (processId, step) => set((state) => ({
        processes: state.processes.map((p) =>
          p.id === processId
            ? {
                ...p,
                plan: [
                  ...p.plan,
                  {
                    resource_id: step?.resource_id ?? state.resources[0]?.id ?? "r1",
                    hold_ticks: step?.hold_ticks ?? 3,
                  },
                ],
              }
            : p
        ),
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      removeStepFromProcess: (processId, stepIndex) => set((state) => ({
        processes: state.processes.map((p) =>
          p.id === processId
            ? { ...p, plan: p.plan.filter((_, i) => i !== stepIndex) }
            : p
        ),
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      reorderStep: (processId, fromIndex, toIndex) => set((state) => ({
        processes: state.processes.map((p) => {
          if (p.id !== processId) return p;
          const newPlan = [...p.plan];
          const [removed] = newPlan.splice(fromIndex, 1);
          newPlan.splice(toIndex, 0, removed);
          return { ...p, plan: newPlan };
        }),
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      // Resource actions
      addResource: (resource) => set((state) => ({
        resources: [
          ...state.resources,
          {
            id: generateResourceId(state.resources),
            name: resource?.name ?? `Resource ${state.resources.length + 1}`,
            instances: resource?.instances ?? 1,
            order: resource?.order ?? state.resources.length + 1,
          },
        ],
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      removeResource: (id) => set((state) => ({
        resources: state.resources.filter((r) => r.id !== id),
        // Drop steps referencing the deleted resource so the workload stays valid.
        processes: state.processes.map((p) => ({
          ...p,
          plan: p.plan.filter((s) => s.resource_id !== id),
        })),
        selectedNodeId: state.selectedNodeId === id ? undefined : state.selectedNodeId,
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      updateResource: (id, updates) => set((state) => {
        const nextId = updates.id?.trim();
        const renamed = Boolean(nextId && nextId !== id);
        return {
          resources: state.resources.map((r) =>
            r.id === id ? { ...r, ...updates, id: renamed ? nextId! : r.id } : r
          ),
          processes: renamed
            ? state.processes.map((p) => ({
                ...p,
                plan: p.plan.map((s) =>
                  s.resource_id === id ? { ...s, resource_id: nextId! } : s
                ),
              }))
            : state.processes,
          selectedNodeId: state.selectedNodeId === id && renamed ? nextId : state.selectedNodeId,
          compareResults: undefined,
          optimizedParams: undefined,
        };
      }),

      // Algorithm & Params
      setAlgorithm: (algorithm) => set({ selectedAlgorithm: algorithm }),

      setParam: <K extends keyof SimulationParams>(key: K, value: SimulationParams[K]) =>
        set((state) => ({
          params: { ...state.params, [key]: value },
          compareResults: undefined,
        })),

      setParams: (params) => set((state) => ({
        params: { ...state.params, ...params },
        compareResults: undefined,
      })),

      setMaxTicks: (maxTicks) => set({
        maxTicks,
        compareResults: undefined,
        optimizedParams: undefined,
      }),
      setSeed: (seed) => set({
        seed,
        compareResults: undefined,
        optimizedParams: undefined,
      }),

      // Presets
      loadPreset: (preset) => set((state) => ({
        processes: preset.processes,
        resources: preset.resources,
        maxTicks: preset.default_max_ticks,
        activePreset: preset,
        selectedAlgorithm: preset.recommended_algorithm ?? state.selectedAlgorithm,
        params: preset.recommended_params
          ? { ...defaultParams, ...preset.recommended_params }
          : defaultParams,
        // Reset playback when loading preset
        currentTick: 0,
        isPlaying: false,
        result: undefined,
        metrics: undefined,
        liveSnapshot: null,
        liveLogs: [],
        isStreaming: false,
        selectedNodeId: undefined,
        // A new workload invalidates any earlier comparison/optimization on the old one.
        compareResults: undefined,
        optimizedParams: undefined,
      })),

      clearPreset: () => set({ activePreset: undefined }),

      // Simulation results
      setSimulationResult: (result, metrics) => set({
        result,
        metrics,
        liveSnapshot: null,
        liveLogs: [],
        isStreaming: false,
        currentTick: 0,
        isPlaying: false,
      }),

      setCompareResults: (compareResults) => set({ compareResults }),

      setOptimizedParams: (optimizedParams) => set({ optimizedParams }),

      clearResults: () => set({
        result: undefined,
        metrics: undefined,
        compareResults: undefined,
        optimizedParams: undefined,
        liveSnapshot: null,
        liveLogs: [],
        isStreaming: false,
        currentTick: 0,
        isPlaying: false,
      }),

      setLiveSnapshot: (liveSnapshot) => set({ liveSnapshot }),
      appendLiveLogs: (logs) => set((state) => ({
        liveLogs: logs.length ? [...state.liveLogs, ...logs] : state.liveLogs,
      })),
      clearLiveLogs: () => set({ liveLogs: [] }),
      setIsStreaming: (isStreaming) => set({ isStreaming }),
      setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),

      // Playback
      setCurrentTick: (tick) => set((state) => ({
        currentTick: Math.max(0, Math.min(tick, state.result?.total_ticks ?? 0)),
      })),

      play: () => set({ isPlaying: true }),
      pause: () => set({ isPlaying: false }),

      stepForward: () => set((state) => ({
        currentTick: Math.min(state.currentTick + 1, state.result?.total_ticks ?? 0),
      })),

      stepBackward: () => set((state) => ({
        currentTick: Math.max(state.currentTick - 1, 0),
      })),

      resetPlayback: () => set({ currentTick: 0, isPlaying: false }),

      setSpeed: (speed) => set({ speed: Math.max(0.5, Math.min(20, speed)) }),

      // UI
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      setView: (view) => set({ view }),

      runSimulation: async () => {
        try {
          const config = get().buildConfig();
          const response = await apiRunSimulation(config);
          set({
            result: response.result,
            metrics: response.metrics,
            liveSnapshot: null,
            isStreaming: false,
            currentTick: 0,
            isPlaying: false,
            view: "simulator",
          });
          toast.success("Simulation completed");
        } catch {
          toast.error("Simulation failed — check that the backend is running");
        }
      },

      runCompare: async (algorithms) => {
        try {
          const config = get().buildConfig();
          const response = await apiRunComparison({
            processes: config.processes,
            resources: config.resources,
            algorithms,
            max_ticks: config.max_ticks,
            seed: config.seed,
            params: config.params as Record<string, unknown>,
          });
          set({ compareResults: response, view: "compare" });
          toast.success("Comparison completed");
        } catch {
          toast.error("Comparison failed");
        }
      },

      optimizeParams: async () => {
        try {
          const { processes, resources, maxTicks, seed } = get();
          if (!processes.length) return;
          const response = await apiOptimizeParameters({
            processes,
            resources,
            max_ticks: maxTicks,
            seed,
          });
          set({ optimizedParams: response });
          toast.success("Best parameters computed for all 9 algorithms");
        } catch {
          toast.error("Could not optimize parameters — check that the backend is running");
        }
      },

      applyRecommendedParams: (algorithm, recommended) => {
        set((state) => ({
          selectedAlgorithm: algorithm,
          params: {
            ...state.params,
            ...(recommended as Partial<SimulationParams>),
          },
          currentTick: 0,
          isPlaying: false,
          result: undefined,
          metrics: undefined,
          view: "simulator",
        }));
        toast.success(`Applied best parameters for ${algorithm.replace(/_/g, " ")}`);
        void get().runSimulation();
      },

      // Helpers
      buildConfig: () => {
        const { processes, resources, selectedAlgorithm, maxTicks, seed, params } = get();
        return {
          processes,
          resources,
          algorithm: selectedAlgorithm,
          max_ticks: maxTicks,
          seed,
          params,
        };
      },

      getSnapshotAtTick: (tick) => {
        const { result } = get();
        return result?.snapshots.find((s) => s.tick === tick);
      },

      getProcessStatsAtTick: (_tick) => {
        const { result } = get();
        if (!result) return {};
        return result.process_stats;
      },
    }),
    {
      name: "deadlocklab-sim-store",
      partialize: (state) => ({
        // Only persist configuration, not results or playback state
        processes: state.processes,
        resources: state.resources,
        selectedAlgorithm: state.selectedAlgorithm,
        params: state.params,
        maxTicks: state.maxTicks,
        seed: state.seed,
        speed: state.speed,
        sidebarOpen: state.sidebarOpen,
      }),
    }
  )
);
