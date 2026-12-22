// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const apiMock = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
}));

vi.mock("axios", () => ({
  default: { create: () => apiMock },
}));

import {
  streamSimulation,
  saveRunToHistory,
  fetchHistory,
  fetchHistoryRun,
  deleteHistoryRun,
  type SimulationConfig,
  type SimulationResult,
} from "./client";

const config = { algorithm: "wait_die" } as unknown as SimulationConfig;
const result = { algorithm: "wait_die" } as unknown as SimulationResult;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("history client functions", () => {
  it("saveRunToHistory posts config+result+metrics to /history", async () => {
    apiMock.post.mockResolvedValue({ data: { id: 7 } });
    const metrics = { total_aborts: 0 } as never;
    await saveRunToHistory(config, result, metrics);
    expect(apiMock.post).toHaveBeenCalledWith("/history", {
      config,
      result,
      metrics,
    });
  });

  it("fetchHistory passes the limit query param", async () => {
    apiMock.get.mockResolvedValue({ data: [] });
    await fetchHistory(10);
    expect(apiMock.get).toHaveBeenCalledWith("/history", { params: { limit: 10 } });
  });

  it("fetchHistoryRun / deleteHistoryRun address a run by id", async () => {
    apiMock.get.mockResolvedValue({ data: { id: 3 } });
    apiMock.delete.mockResolvedValue({ data: {} });
    await fetchHistoryRun(3);
    await deleteHistoryRun(3);
    expect(apiMock.get).toHaveBeenCalledWith("/history/3");
    expect(apiMock.delete).toHaveBeenCalledWith("/history/3");
  });
});

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  url: string;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  emit(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

describe("streamSimulation", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("connects to /api/ws/simulate, sends config on open, forwards events", () => {
    const onSnapshot = vi.fn();
    const onComplete = vi.fn();
    const onError = vi.fn();

    const handle = streamSimulation(config, { onSnapshot, onComplete, onError });
    const ws = FakeWebSocket.instances[0];
    expect(ws.url).toContain("/api/ws/simulate");

    ws.onopen?.();
    expect(ws.sent).toEqual([JSON.stringify(config)]);

    const snapshot = { tick: 0 };
    ws.emit({ type: "snapshot", snapshot });
    expect(onSnapshot).toHaveBeenCalledWith(snapshot);

    const fullResult = { algorithm: "wait_die", total_ticks: 1 };
    const metrics = { throughput: 1 };
    ws.emit({ type: "complete", result: fullResult, metrics });
    expect(onComplete).toHaveBeenCalledWith({ result: fullResult, metrics });
    expect(ws.closed).toBe(true);

    handle.close(); // idempotent after completion
  });

  it("surfaces server error messages and malformed payloads", () => {
    const onError = vi.fn();
    streamSimulation(config, { onComplete: vi.fn(), onError });
    const ws = FakeWebSocket.instances[0];

    ws.emit({ type: "error", detail: "invalid simulation config" });
    expect(onError).toHaveBeenCalledWith("invalid simulation config");

    ws.onmessage?.({ data: "not json" });
    expect(onError).toHaveBeenCalledWith("Malformed message from stream");
  });

  it("close() shuts the socket and silences later errors", () => {
    const onError = vi.fn();
    const handle = streamSimulation(config, { onComplete: vi.fn(), onError });
    const ws = FakeWebSocket.instances[0];
    handle.close();
    expect(ws.closed).toBe(true);
    ws.onerror?.();
    expect(onError).not.toHaveBeenCalled();
  });
});
