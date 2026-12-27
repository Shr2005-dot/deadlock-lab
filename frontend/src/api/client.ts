import axios from "axios";

// Types matching backend schemas
export type AlgorithmName =
  | "wait_die"
  | "wound_wait"
  | "no_wait"
  | "conservative_2pl"
  | "hierarchical"
  | "havenders"
  | "timeout_based"
  | "randomized_backoff"
  | "resource_preemption";

export interface Step {
  resource_id: string;
  hold_ticks: number;
}

export interface Process {
  id: string;
  name: string;
  priority: number;
  timestamp: number;
  arrival_tick: number;
  plan: Step[];
}

export interface Resource {
  id: string;
  name: string;
  instances: number;
  order: number;
}

export interface SimulationParams {
  timeout?: number;
  backoff_min?: number;
  backoff_max?: number;
  priorities?: Record<string, number>;
  aging_enabled?: boolean;
  aging_threshold?: number;
  havender_request_all?: boolean;
  havender_release_on_deny?: boolean;
  havender_ascending_order?: boolean;
}

export interface SimulationConfig {
  processes: Process[];
  resources: Resource[];
  algorithm: AlgorithmName;
  max_ticks: number;
  seed?: number;
  params: SimulationParams;
}

export type EventType =
  | "REQUEST"
  | "GRANT"
  | "WAIT"
  | "ABORT"
  | "PREEMPT"
  | "RELEASE"
  | "RESTART"
  | "FINISH"
  | "DEADLOCK";

export interface LogEntry {
  tick: number;
  type: EventType;
  process_id: string;
  resource_id?: string;
  message: string;
}

export interface Snapshot {
  tick: number;
  nodes: Record<string, unknown>[];
  request_edges: { from: string; to: string }[];
  hold_edges: { from: string; to: string }[];
  waiting_processes: string[];
  rag_json?: {
    nodes: Array<{
      id: string;
      type: string;
      position?: { x: number; y: number };
      data: Record<string, unknown>;
    }>;
    edges: Array<{
      id: string;
      source: string;
      target: string;
      type?: string;
      data?: Record<string, unknown>;
    }>;
  };
  cycle?: string[] | string[][];
}

export interface ProcessStats {
  process_id: string;
  requests_made: number;
  grants_received: number;
  aborts: number;
  preemptions: number;
  waits: number;
  total_wait_ticks: number;
  finished: boolean;
  finish_tick?: number;
}

export interface SimulationResult {
  simulation_id: string;
  algorithm: string;
  total_ticks: number;
  total_events: number;
  total_deadlocks: number;
  deadlock_ticks: number[];
  stopped_reason: string;
  logs: LogEntry[];
  snapshots: Snapshot[];
  process_stats: Record<string, ProcessStats>;
}

export interface RunMetrics {
  total_aborts: number;
  avg_waiting_time: number;
  max_waiting_time: number;
  throughput: number;
  makespan: number;
  starvation_count: number;
  avg_restarts: number;
  total_deadlocks: number;
  total_events: number;
}

export interface SimulateResponse {
  result: SimulationResult;
  metrics: RunMetrics;
}

export interface AlgorithmParam {
  name: string;
  type: "int" | "float" | "bool" | "str";
  default: unknown;
  description: string;
}

export interface AlgorithmInfo {
  name: string;
  description: string;
  breaks_coffman_condition: string;
  parameters: AlgorithmParam[];
}

export interface CompareEntry {
  algorithm: string;
  total_aborts: number;
  avg_waiting_time: number;
  max_waiting_time: number;
  throughput: number;
  makespan: number;
  starvation_count: number;
  avg_restarts: number;
  total_deadlocks: number;
  total_events: number;
  stopped_reason: string;
}

export interface CompareResult {
  algorithms: CompareEntry[];
}

export interface CompareRequest {
  processes: Process[];
  resources: Resource[];
  algorithms: AlgorithmName[];
  max_ticks: number;
  seed?: number;
  params?: Record<string, unknown>;
}

export interface Preset {
  name: string;
  description: string;
  processes: Process[];
  resources: Resource[];
  default_max_ticks: number;
  recommended_algorithm?: AlgorithmName;
  recommended_params?: Partial<SimulationParams>;
}

// Optional remote backend origin (e.g. https://deadlock-lab-5dbbc5d6.fastapicloud.dev).
// Defaults to relative "/api" so Vite's local dev proxy works out of the box.
const API_ORIGIN = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/+$/, "");
const API_BASE_URL = API_ORIGIN ? `${API_ORIGIN}/api` : "/api";

// Axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

// API functions
export async function fetchAlgorithms(): Promise<AlgorithmInfo[]> {
  const response = await api.get<AlgorithmInfo[]>("/algorithms");
  return response.data;
}

export async function runSimulation(config: SimulationConfig): Promise<SimulateResponse> {
  const response = await api.post<SimulateResponse>("/simulate", config);
  return response.data;
}

export async function runComparison(request: CompareRequest): Promise<CompareResult> {
  const response = await api.post<CompareResult>("/compare", request);
  return response.data;
}

export async function fetchPresets(): Promise<Preset[]> {
  const response = await api.get<Preset[]>("/presets");
  return response.data;
}

// ---------------------------------------------------------------------------
// Simulation history (SQLite-backed, optional)
// ---------------------------------------------------------------------------

export interface HistorySummary {
  id: number;
  created_at: string;
  algorithm: string;
  stopped_reason: string;
  total_ticks: number;
  total_events: number;
  total_deadlocks: number;
  metrics?: RunMetrics | null;
}

export interface HistoryEntry extends HistorySummary {
  config: SimulationConfig;
  result: SimulationResult;
}

/** Persist one finished run (config + result + optional metrics). */
export async function saveRunToHistory(
  config: SimulationConfig,
  result: SimulationResult,
  metrics?: RunMetrics | null
): Promise<HistoryEntry> {
  const response = await api.post<HistoryEntry>("/history", { config, result, metrics: metrics ?? undefined });
  return response.data;
}

/** List saved runs, newest first. */
export async function fetchHistory(limit = 50): Promise<HistorySummary[]> {
  const response = await api.get<HistorySummary[]>("/history", { params: { limit } });
  return response.data;
}

/** Fetch one full saved run. */
export async function fetchHistoryRun(id: number): Promise<HistoryEntry> {
  const response = await api.get<HistoryEntry>(`/history/${id}`);
  return response.data;
}

/** Delete one saved run. */
export async function deleteHistoryRun(id: number): Promise<void> {
  await api.delete(`/history/${id}`);
}

// ---------------------------------------------------------------------------
// Parameter Optimization (Empirical best parameters for all 9 algorithms)
// ---------------------------------------------------------------------------

export interface RecommendedParamEntry {
  algorithm: AlgorithmName;
  label: string;
  category: string;
  breaks_coffman: string;
  has_tunable_params: boolean;
  recommended_params: Record<string, unknown>;
  score: number;
  stopped_reason: string;
  metrics: RunMetrics;
  baseline_score: number;
  baseline_metrics: RunMetrics;
  candidates_tested: number;
  reason: string;
  workload_advice: string[];
}

export interface OptimizeParamsRequest {
  processes: Process[];
  resources: Resource[];
  max_ticks: number;
  seed?: number;
}

export interface OptimizeParamsResponse {
  recommendations: RecommendedParamEntry[];
  best_overall_algorithm: AlgorithmName;
  workload_summary: {
    process_count: number;
    resource_count: number;
    avg_hold_ticks: number;
    max_hold_ticks: number;
    has_order_violation: boolean;
    has_priority_spread: boolean;
  };
}

/** Find the empirically best parameters for all 9 algorithms on the given workload. */
export async function optimizeParameters(
  request: OptimizeParamsRequest
): Promise<OptimizeParamsResponse> {
  const response = await api.post<OptimizeParamsResponse>("/optimize-params", request);
  return response.data;
}

// ---------------------------------------------------------------------------
// Live tick streaming (WebSocket)
// ---------------------------------------------------------------------------

export interface StreamHandlers {
  onSnapshot?: (snapshot: Snapshot, tickLogs?: LogEntry[]) => void;
  onComplete: (response: SimulateResponse) => void;
  onError?: (message: string) => void;
}

/**
 * Stream a simulation tick-by-tick over `/api/ws/simulate`.
 * Snapshots and matching tick events arrive as they are replayed, followed by
 * one completion message carrying the full result + metrics.
 * Returns a handle whose `close()` aborts the stream.
 */
export function streamSimulation(
  config: SimulationConfig,
  handlers: StreamHandlers
): { close: () => void } {
  const wsUrl = API_ORIGIN
    ? `${API_ORIGIN.replace(/^http/, "ws")}/api/ws/simulate`
    : `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/api/ws/simulate`;
  const ws = new WebSocket(wsUrl);
  let closedByClient = false;
  let finished = false;
  let terminalError = false;

  const reportError = (msg: string, isTerminal = false) => {
    if (closedByClient || finished) return;
    if (isTerminal && terminalError) return;
    if (isTerminal) terminalError = true;
    handlers.onError?.(msg);
  };

  ws.onopen = () => {
    if (closedByClient) {
      ws.close();
      return;
    }
    try {
      ws.send(JSON.stringify(config));
    } catch {
      reportError("Could not send simulation configuration to stream", true);
    }
  };
  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data as string) as {
        type?: string;
        snapshot?: Snapshot;
        logs?: LogEntry[];
        result?: SimulationResult;
        metrics?: RunMetrics;
        detail?: string;
      };
      if (msg.type === "snapshot" && msg.snapshot) {
        if (msg.logs !== undefined) {
          handlers.onSnapshot?.(msg.snapshot, msg.logs);
        } else {
          handlers.onSnapshot?.(msg.snapshot);
        }
      } else if (msg.type === "complete" && msg.result) {
        finished = true;
        handlers.onComplete({ result: msg.result, metrics: msg.metrics as RunMetrics });
        ws.close();
      } else if (msg.type === "error") {
        reportError(msg.detail ?? "Stream error", true);
        ws.close();
      }
    } catch {
      reportError("Malformed message from stream", false);
    }
  };
  ws.onerror = () => {
    reportError("WebSocket connection failed — check that the backend is running on :8000", true);
  };
  ws.onclose = (event) => {
    if (!finished && !closedByClient && !terminalError) {
      reportError(
        event.reason || `Stream closed unexpectedly (code ${event.code})`,
        true
      );
    }
  };

  return {
    close: () => {
      closedByClient = true;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    },
  };
}

export default api;