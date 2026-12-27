// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

const apiMocks = vi.hoisted(() => ({
  fetchPresets: vi.fn(),
  runSimulation: vi.fn(),
  runComparison: vi.fn(),
}));

vi.mock("../api/client", () => ({
  fetchPresets: apiMocks.fetchPresets,
  runSimulation: apiMocks.runSimulation,
  runComparison: apiMocks.runComparison,
}));

// Recharts measures its container (0x0 in jsdom); replace charts with
// inert passthroughs — chart math is covered by the logic tests.
vi.mock("recharts", () => {
  const passthrough = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const stub = () => null;
  return {
    BarChart: passthrough,
    Bar: passthrough,
    XAxis: stub,
    YAxis: stub,
    CartesianGrid: stub,
    Tooltip: stub,
    ResponsiveContainer: passthrough,
    Cell: stub,
    LabelList: stub,
    RadarChart: passthrough,
    PolarGrid: stub,
    PolarAngleAxis: stub,
    PolarRadiusAxis: stub,
    Radar: passthrough,
    Legend: stub,
  };
});

import { ComparePage } from "./ComparePage";
import { useSimStore } from "../store/simStore";
import type { CompareEntry, Preset } from "../api/client";

const initialState = useSimStore.getState();

const PRESET: Preset = {
  name: "print_spooler_deadlock",
  description: "OS print spooler circular wait",
  default_max_ticks: 500,
  processes: [
    { id: "p1", name: "P1", priority: 0, timestamp: 1, arrival_tick: 0, plan: [] },
  ],
  resources: [{ id: "r1", name: "R1", instances: 1, order: 1 }],
};

function entry(algorithm: string): CompareEntry {
  return {
    algorithm: algorithm as CompareEntry["algorithm"],
    total_aborts: 1, avg_waiting_time: 2, max_waiting_time: 5, throughput: 0.3,
    makespan: 10, starvation_count: 0, avg_restarts: 0.5,
    total_deadlocks: 0, total_events: 20, stopped_reason: "completed",
  };
}

beforeAll(() => {
  class Stub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as Record<string, unknown>).IntersectionObserver = Stub;
  (globalThis as Record<string, unknown>).ResizeObserver = Stub;
});

beforeEach(() => {
  localStorage.clear();
  useSimStore.setState(initialState);
  apiMocks.fetchPresets.mockReset().mockResolvedValue([PRESET]);
  apiMocks.runComparison.mockReset().mockResolvedValue({ algorithms: [] });
  apiMocks.runSimulation.mockReset();
});

afterEach(() => cleanup());

describe("ComparePage", () => {
  it("defaults to all 9 algorithms selected", async () => {
    render(<ComparePage />);
    expect(screen.getByText("9 of 9 selected")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Run \(9\)/i })).toBeTruthy();
    // Presets arrive asynchronously from the API.
    expect(await screen.findByRole("button", { name: /print spooler deadlock/i })).toBeTruthy();
  });

  it("toggling an algorithm updates the selection count and Run label", async () => {
    render(<ComparePage />);
    fireEvent.click(screen.getByRole("button", { name: /No-Wait/i }));
    expect(screen.getByText("8 of 9 selected")).toBeTruthy();
    expect(await screen.findByRole("button", { name: /Run \(8\)/i })).toBeTruthy();
  });

  it("loads a preset into the workload summary", async () => {
    render(<ComparePage />);
    fireEvent.click(await screen.findByRole("button", { name: /print spooler deadlock/i }));
    expect(await screen.findByText(/Preset: print spooler deadlock/)).toBeTruthy();
    expect(useSimStore.getState().activePreset?.name).toBe("print_spooler_deadlock");
  });

  it("runs the comparison and declares an honest tie in the Best card", async () => {
    // Identical metrics -> identical composite scores -> tie.
    apiMocks.runComparison.mockResolvedValue({ algorithms: [entry("wait_die"), entry("no_wait")] });
    render(<ComparePage />);

    // Auto-runs for the currently selected workload / preset.
    fireEvent.click(await screen.findByRole("button", { name: /print spooler deadlock/i }));

    expect(await screen.findByText(/Best algorithms for this workload \(tied\)/)).toBeTruthy();
    expect(screen.getByText(/All 2 algorithms tied/)).toBeTruthy();
    expect(apiMocks.runComparison).toHaveBeenCalled();
    expect(apiMocks.runComparison.mock.calls[apiMocks.runComparison.mock.calls.length - 1][0].algorithms).toHaveLength(9);

    // Charts + unified sortable ranking table render for the results.
    expect(screen.getByText("Algorithm Ranking")).toBeTruthy();
    expect(screen.getAllByText("Total Aborts").length).toBeGreaterThan(0);
    const table = screen.getByRole("table");
    expect(within(table).getByText("Wait-Die")).toBeTruthy();
    expect(within(table).getByText("No-Wait")).toBeTruthy();
  });

  it("supports selecting None (Custom Workload) to deselect any preset", async () => {
    render(<ComparePage />);
    fireEvent.click(await screen.findByRole("button", { name: /print spooler deadlock/i }));
    expect(useSimStore.getState().activePreset?.name).toBe("print_spooler_deadlock");

    fireEvent.click(screen.getByRole("button", { name: /None \(Custom Workload\)/i }));
    expect(useSimStore.getState().activePreset).toBeUndefined();
    expect(screen.getByText("Workload: None (Custom)")).toBeTruthy();
  });
});
