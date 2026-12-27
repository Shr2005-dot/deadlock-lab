// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

const apiMocks = vi.hoisted(() => ({
  runSimulation: vi.fn(),
  runComparison: vi.fn(),
}));

vi.mock("../api/client", () => ({
  runSimulation: apiMocks.runSimulation,
  runComparison: apiMocks.runComparison,
}));

import { useSimStore } from "./simStore";
import type {
  CompareResult,
  Preset,
  RunMetrics,
  SimulationResult,
} from "../api/client";

// Captured once (fresh jsdom localStorage -> documented defaults) and
// restored before every test.
const initialState = useSimStore.getState();

function resetStore() {
  localStorage.clear();
  apiMocks.runSimulation.mockReset();
  apiMocks.runComparison.mockReset();
  useSimStore.setState(initialState);
}

beforeEach(resetStore);

const state = () => useSimStore.getState();

function makeResult(overrides: Partial<SimulationResult> = {}): SimulationResult {
  return {
    simulation_id: "sim-test",
    algorithm: "wait_die",
    total_ticks: 4,
    total_events: 3,
    total_deadlocks: 0,
    deadlock_ticks: [],
    stopped_reason: "completed",
    logs: [],
    snapshots: [],
    process_stats: {},
    ...overrides,
  };
}

function makeMetrics(): RunMetrics {
  return {
    total_aborts: 1,
    avg_waiting_time: 1.5,
    max_waiting_time: 3,
    throughput: 0.5,
    makespan: 4,
    starvation_count: 0,
    avg_restarts: 0.5,
    total_deadlocks: 0,
    total_events: 3,
  };
}

function makePreset(): Preset {
  return {
    name: "test_preset",
    description: "unit test preset",
    default_max_ticks: 123,
    processes: [
      { id: "px", name: "PX", priority: 0, timestamp: 9, arrival_tick: 0, plan: [] },
    ],
    resources: [{ id: "rx", name: "RX", instances: 2, order: 7 }],
  };
}

describe("process editing actions", () => {
  it("addProcess appends with defaults and unique generated ids", () => {
    const before = state().processes.length;
    state().addProcess();
    state().addProcess({ name: "Custom" });
    const procs = state().processes;
    expect(procs).toHaveLength(before + 2);
    expect(procs[before].plan).toEqual([]);
    expect(procs[before + 1].name).toBe("Custom");
    const ids = new Set(procs.map((p) => p.id));
    expect(ids.size).toBe(procs.length);
  });

  it("removeProcess and updateProcess are targeted by id", () => {
    const [first] = state().processes;
    state().updateProcess(first.id, { name: "Renamed" });
    expect(state().processes[0].name).toBe("Renamed");
    state().removeProcess(first.id);
    expect(state().processes.find((p) => p.id === first.id)).toBeUndefined();
  });

  it("addStepToProcess defaults to the first resource and hold 3", () => {
    const pid = state().processes[0].id;
    state().addStepToProcess(pid);
    const plan = state().processes[0].plan;
    expect(plan[plan.length - 1]).toEqual({
      resource_id: state().resources[0].id,
      hold_ticks: 3,
    });
  });

  it("removeStepFromProcess and reorderStep mutate only the target plan", () => {
    const pid = state().processes[0].id;
    state().addStepToProcess(pid, { resource_id: "r1", hold_ticks: 1 });
    state().addStepToProcess(pid, { resource_id: "r1", hold_ticks: 2 });
    const plan = state().processes[0].plan;
    state().reorderStep(pid, plan.length - 1, 0);
    const reordered = state().processes[0].plan;
    expect(reordered[0].hold_ticks).toBe(2);
    state().removeStepFromProcess(pid, 0);
    expect(state().processes[0].plan).toHaveLength(plan.length - 1);
  });
});

describe("resource editing actions", () => {
  it("addResource uses caller overrides and generated unique ids", () => {
    state().addResource();
    state().addResource({ name: "GPU", instances: 4, order: 9 });
    const resources = state().resources;
    const gpu = resources.find((r) => r.name === "GPU");
    expect(gpu?.instances).toBe(4);
    expect(new Set(resources.map((r) => r.id)).size).toBe(resources.length);
  });

  it("updateResource / removeResource by id", () => {
    const [first] = state().resources;
    state().updateResource(first.id, { instances: 3 });
    expect(state().resources[0].instances).toBe(3);
    state().removeResource(first.id);
    expect(state().resources.find((r) => r.id === first.id)).toBeUndefined();
  });
});

describe("algorithm & parameter actions", () => {
  it("setAlgorithm, setParam, setParams, setMaxTicks and setSeed", () => {
    state().setAlgorithm("wound_wait");
    expect(state().selectedAlgorithm).toBe("wound_wait");
    state().setParam("timeout", 9);
    expect(state().params.timeout).toBe(9);
    state().setParams({ backoff_min: 2, aging_enabled: true });
    expect(state().params.backoff_min).toBe(2);
    expect(state().params.aging_enabled).toBe(true);
    expect(state().params.timeout).toBe(9); // earlier edits preserved
    state().setMaxTicks(321);
    state().setSeed(undefined);
    expect(state().maxTicks).toBe(321);
    expect(state().seed).toBeUndefined();
  });
});

describe("presets", () => {
  it("loadPreset replaces the workload and clears stale results (regression)", () => {
    const preset = makePreset();
    state().setSimulationResult(makeResult(), makeMetrics());
    state().setCompareResults({ algorithms: [] } as CompareResult);
    state().setCurrentTick(3);
    state().loadPreset(preset);

    const s = state();
    expect(s.processes).toEqual(preset.processes);
    expect(s.resources).toEqual(preset.resources);
    expect(s.maxTicks).toBe(123);
    expect(s.activePreset).toEqual(preset);
    expect(s.result).toBeUndefined();
    expect(s.metrics).toBeUndefined();
    expect(s.compareResults).toBeUndefined();
    expect(s.currentTick).toBe(0);
    expect(s.isPlaying).toBe(false);
  });

  it("generated ids never collide with preset ids (regression)", () => {
    const preset = makePreset();
    preset.processes = ["p1", "p2", "p3", "p4"].map((id) => ({
      id, name: id, priority: 0, timestamp: 0, arrival_tick: 0, plan: [],
    }));
    preset.resources = [
      { id: "r1", name: "r1", instances: 1, order: 1 },
      { id: "r2", name: "r2", instances: 1, order: 2 },
    ];
    state().loadPreset(preset);
    state().addProcess();
    state().addResource();
    const pIds = state().processes.map((p) => p.id);
    const rIds = state().resources.map((r) => r.id);
    expect(new Set(pIds).size).toBe(pIds.length);
    expect(new Set(rIds).size).toBe(rIds.length);
  });

  it("clearPreset only unsets the active preset", () => {
    state().loadPreset(makePreset());
    state().clearPreset();
    expect(state().activePreset).toBeUndefined();
    expect(state().processes).toHaveLength(1);
  });

  it("loadPreset applies recommended algorithm and params when provided", () => {
    const preset = {
      ...makePreset(),
      recommended_algorithm: "timeout_based" as const,
      recommended_params: { timeout: 3 },
    };
    state().loadPreset(preset);
    expect(state().selectedAlgorithm).toBe("timeout_based");
    expect(state().params.timeout).toBe(3);
  });
});

describe("results & playback", () => {
  it("setSimulationResult stores payload and resets playback", () => {
    state().setSimulationResult(makeResult(), makeMetrics());
    state().setCurrentTick(3);
    state().play();
    state().setSimulationResult(makeResult({ total_ticks: 9 }), makeMetrics());
    expect(state().result?.total_ticks).toBe(9);
    expect(state().currentTick).toBe(0);
    expect(state().isPlaying).toBe(false);
  });

  it("setCurrentTick clamps to [0, total_ticks]", () => {
    state().setSimulationResult(makeResult({ total_ticks: 4 }), makeMetrics());
    state().setCurrentTick(999);
    expect(state().currentTick).toBe(4);
    state().setCurrentTick(-5);
    expect(state().currentTick).toBe(0);
  });

  it("stepForward/stepBackward/resetPlayback/play/pause respect bounds", () => {
    state().setSimulationResult(makeResult({ total_ticks: 2 }), makeMetrics());
    state().stepBackward();
    expect(state().currentTick).toBe(0);
    state().stepForward();
    state().stepForward();
    state().stepForward();
    expect(state().currentTick).toBe(2);
    state().play();
    expect(state().isPlaying).toBe(true);
    state().pause();
    state().resetPlayback();
    expect(state().isPlaying).toBe(false);
    expect(state().currentTick).toBe(0);
  });

  it("setSpeed clamps to [0.5, 20]", () => {
    state().setSpeed(100);
    expect(state().speed).toBe(20);
    state().setSpeed(0);
    expect(state().speed).toBe(0.5);
    state().setSpeed(7);
    expect(state().speed).toBe(7);
  });

  it("clearResults clears result, metrics, comparison and playback", () => {
    state().setSimulationResult(makeResult(), makeMetrics());
    state().setCompareResults({ algorithms: [] } as CompareResult);
    state().play();
    state().clearResults();
    expect(state().result).toBeUndefined();
    expect(state().metrics).toBeUndefined();
    expect(state().compareResults).toBeUndefined();
    expect(state().isPlaying).toBe(false);
  });

  it("getSnapshotAtTick finds snapshots by tick and misses cleanly", () => {
    const snap = { tick: 2 } as SimulationResult["snapshots"][number];
    state().setSimulationResult(makeResult({ snapshots: [snap] }), makeMetrics());
    expect(state().getSnapshotAtTick(2)).toBe(snap);
    expect(state().getSnapshotAtTick(99)).toBeUndefined();
  });
});

describe("buildConfig", () => {
  it("assembles the API config from current state", () => {
    state().setAlgorithm("no_wait");
    state().setMaxTicks(77);
    const config = state().buildConfig();
    expect(config.algorithm).toBe("no_wait");
    expect(config.max_ticks).toBe(77);
    expect(config.processes).toEqual(state().processes);
    expect(config.resources).toEqual(state().resources);
    expect(config.seed).toBe(state().seed);
    expect(config.params).toEqual(state().params);
  });
});

describe("async run actions", () => {
  it("runSimulation stores the API response on success", async () => {
    const result = makeResult();
    const metrics = makeMetrics();
    apiMocks.runSimulation.mockResolvedValue({ result, metrics });

    await state().runSimulation();

    expect(apiMocks.runSimulation).toHaveBeenCalledTimes(1);
    const sent = apiMocks.runSimulation.mock.calls[0][0];
    expect(sent.algorithm).toBe(state().selectedAlgorithm);
    expect(state().result).toBe(result);
    expect(state().metrics).toBe(metrics);
    expect(state().view).toBe("simulator");
  });

  it("runSimulation leaves prior results untouched on failure", async () => {
    apiMocks.runSimulation.mockRejectedValue(new Error("network down"));
    await state().runSimulation();
    expect(state().result).toBeUndefined();
    expect(state().metrics).toBeUndefined();
  });

  it("runCompare posts the workload for the requested algorithms", async () => {
    const compare = { algorithms: [] } as unknown as CompareResult;
    apiMocks.runComparison.mockResolvedValue(compare);

    await state().runCompare(["wait_die", "no_wait"]);

    const sent = apiMocks.runComparison.mock.calls[0][0];
    expect(sent.algorithms).toEqual(["wait_die", "no_wait"]);
    expect(sent.processes).toEqual(state().processes);
    expect(sent.max_ticks).toBe(state().maxTicks);
    expect(state().compareResults).toBe(compare);
    expect(state().view).toBe("compare");
  });

  it("runCompare swallows API failures without setting results", async () => {
    apiMocks.runComparison.mockRejectedValue(new Error("boom"));
    await state().runCompare(["wait_die"]);
    expect(state().compareResults).toBeUndefined();
  });
});
