// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

const apiMocks = vi.hoisted(() => ({
  fetchPresets: vi.fn(),
  fetchAlgorithms: vi.fn(),
  runSimulation: vi.fn(),
  runComparison: vi.fn(),
  saveRunToHistory: vi.fn(),
  streamSimulation: vi.fn(),
}));

vi.mock("../api/client", () => ({
  fetchPresets: apiMocks.fetchPresets,
  fetchAlgorithms: apiMocks.fetchAlgorithms,
  runSimulation: apiMocks.runSimulation,
  runComparison: apiMocks.runComparison,
  saveRunToHistory: apiMocks.saveRunToHistory,
  streamSimulation: apiMocks.streamSimulation,
}));

// React Flow uses ResizeObserver and SVG layout measurements unavailable in jsdom.
// Render lightweight node/edge placeholders so we can assert RAG topology & state.
vi.mock("@xyflow/react", async () => {
  const React = await import("react");
  return {
    ReactFlowProvider: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    ReactFlow: ({
      nodes = [],
      edges = [],
      nodeTypes = {},
      onNodeClick,
      children,
    }: any) => (
      <div data-testid="react-flow-mock">
        {nodes.map((n: any) => {
          const Comp = nodeTypes[n.type];
          return (
            <div key={n.id} data-testid={`rag-node-${n.id}`} onClick={(e) => onNodeClick?.(e, n)}>
              {Comp ? <Comp data={n.data} /> : n.id}
            </div>
          );
        })}
        {edges.map((e: any) => (
          <div key={e.id} data-testid={`rag-edge-${e.id}`} data-edge-type={e.type}>
            {e.source}→{e.target} ({e.type})
          </div>
        ))}
        {children}
      </div>
    ),
    Background: () => null,
    BackgroundVariant: { Dots: "dots" },
    Controls: () => null,
    MiniMap: () => null,
    BaseEdge: () => null,
    EdgeLabelRenderer: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
    getBezierPath: () => ["M0,0", 0, 0],
    useNodesState: (init: any) => React.useState(init),
    useEdgesState: (init: any) => React.useState(init),
    useReactFlow: () => ({ fitView: vi.fn() }),
    Handle: () => null,
    Position: { Left: "left", Right: "right" },
  };
});

import { SimulatorPage } from "./SimulatorPage";
import { useSimStore } from "../store/simStore";
import type { AlgorithmInfo, Preset, RunMetrics, SimulationResult } from "../api/client";

const initialState = useSimStore.getState();

const PRESETS: Preset[] = [
  {
    name: "print_spooler_deadlock",
    description: "OS print spooler circular wait",
    default_max_ticks: 200,
    processes: [
      { id: "p1", name: "P1", priority: 0, timestamp: 1, arrival_tick: 0, plan: [{ resource_id: "r1", hold_ticks: 2 }] },
      { id: "p2", name: "P2", priority: 0, timestamp: 2, arrival_tick: 0, plan: [{ resource_id: "r1", hold_ticks: 2 }] },
    ],
    resources: [{ id: "r1", name: "R1", instances: 1, order: 1 }],
  },
];

const ALGOS: AlgorithmInfo[] = [
  {
    name: "wait_die",
    description: "Older waits, younger dies.",
    breaks_coffman_condition: "Hold and Wait",
    parameters: [],
  },
];

function makeSimResponse(): { result: SimulationResult; metrics: RunMetrics } {
  return {
    result: {
      simulation_id: "sim-1",
      algorithm: "wait_die",
      total_ticks: 2,
      total_events: 2,
      total_deadlocks: 1,
      deadlock_ticks: [1],
      stopped_reason: "deadlock",
      logs: [
        { tick: 0, type: "GRANT", process_id: "p1", resource_id: "r1", message: "p1 granted r1" },
        { tick: 1, type: "WAIT", process_id: "p2", resource_id: "r1", message: "p2 waiting for r1" },
      ],
      snapshots: [
        {
          tick: 0,
          nodes: [],
          request_edges: [],
          hold_edges: [{ from: "r1", to: "p1" }],
          waiting_processes: [],
          rag_json: {
            nodes: [
              { id: "p1", type: "process", data: { label: "p1", node_type: "process" } },
              { id: "p2", type: "process", data: { label: "p2", node_type: "process" } },
              { id: "r1", type: "resource", data: { label: "r1", node_type: "resource", instances: 1 } },
            ],
            edges: [],
          },
          cycle: undefined,
        },
        {
          tick: 1,
          nodes: [],
          request_edges: [{ from: "p2", to: "r1" }],
          hold_edges: [{ from: "r1", to: "p1" }],
          waiting_processes: ["p2"],
          rag_json: {
            nodes: [
              { id: "p1", type: "process", data: { label: "p1", node_type: "process" } },
              { id: "p2", type: "process", data: { label: "p2", node_type: "process" } },
              { id: "r1", type: "resource", data: { label: "r1", node_type: "resource", instances: 1 } },
            ],
            edges: [],
          },
          cycle: ["p2", "r1", "p1"],
        },
      ],
      process_stats: {},
    },
    metrics: {
      total_aborts: 0,
      avg_waiting_time: 1,
      max_waiting_time: 1,
      throughput: 0.5,
      makespan: 2,
      starvation_count: 0,
      avg_restarts: 0,
      total_deadlocks: 1,
      total_events: 2,
    },
  };
}

beforeAll(() => {
  class IOStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as Record<string, unknown>).IntersectionObserver = IOStub;
  (globalThis as Record<string, unknown>).ResizeObserver = IOStub;
});

beforeEach(() => {
  localStorage.clear();
  useSimStore.setState(initialState);
  apiMocks.fetchPresets.mockReset().mockResolvedValue(PRESETS);
  apiMocks.fetchAlgorithms.mockReset().mockResolvedValue(ALGOS);
  apiMocks.runSimulation.mockReset().mockResolvedValue(makeSimResponse());
  apiMocks.runComparison.mockReset();
  apiMocks.saveRunToHistory.mockReset();
  apiMocks.streamSimulation.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("SimulatorPage", () => {
  it("switches cleanly between Workload and Algorithm tabs", async () => {
    render(<SimulatorPage />);
    expect(screen.getByText(/Workload Preset/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Prevention Algorithm/i)).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Algorithm" }));
    expect(await screen.findByLabelText(/Prevention Algorithm/i)).toBeTruthy();
    expect(screen.queryByText(/Workload Preset/i)).toBeNull();
  });

  it("renders preview RAG nodes & planned edges and lets user select a process", () => {
    render(<SimulatorPage />);
    expect(screen.getByTestId("rag-node-p1")).toBeTruthy();
    expect(screen.getByTestId("rag-node-p2")).toBeTruthy();
    expect(screen.getByTestId("rag-node-r1")).toBeTruthy();
    expect(screen.getByTestId("rag-edge-preview-p1->r1").getAttribute("data-edge-type")).toBe("preview");

    fireEvent.click(screen.getByTestId("rag-node-p1"));
    expect(useSimStore.getState().selectedNodeId).toBe("p1");
  });

  it("runs simulation, advances playback ticks, and shows deadlock cycle + event log", async () => {
    render(<SimulatorPage />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /run simulation/i }));
    });

    expect(apiMocks.runSimulation).toHaveBeenCalledTimes(1);
    expect(screen.getByText("p1 granted r1")).toBeTruthy();
    expect(screen.getByText("p2 waiting for r1")).toBeTruthy();
    expect(screen.getByTestId("rag-edge-hold-r1->p1").getAttribute("data-edge-type")).toBe("hold");

    // Pause auto-playback, then step forward to tick 1 where deadlock cycle occurs
    fireEvent.click(screen.getByRole("button", { name: "Pause simulation" }));
    fireEvent.click(screen.getByRole("button", { name: "Step forward one tick" }));
    expect(screen.getByText("DEADLOCK")).toBeTruthy();
    expect(screen.getByTestId("rag-edge-req-p2->r1").getAttribute("data-edge-type")).toBe("cycle");
  });

  it("does not display the Stream live option", () => {
    render(<SimulatorPage />);
    expect(screen.queryByRole("button", { name: /stream live/i })).toBeNull();
  });

  it("allows clearing preset via None (Custom Workload) while keeping processes and resources", async () => {
    render(<SimulatorPage />);
    const dropdownBtn = await screen.findByRole("button", { name: /None \(Custom Workload\)/i });
    fireEvent.click(dropdownBtn);
    fireEvent.click(await screen.findByText("print spooler deadlock"));
    expect(useSimStore.getState().activePreset?.name).toBe("print_spooler_deadlock");

    // Reopen and choose None (Custom Workload)
    fireEvent.click(screen.getByRole("button", { name: /print spooler deadlock/i }));
    fireEvent.click(screen.getByText("None (Custom Workload)"));
    expect(useSimStore.getState().activePreset).toBeUndefined();
    expect(useSimStore.getState().processes).toHaveLength(2);
    expect(useSimStore.getState().resources).toHaveLength(1);
  });
});
