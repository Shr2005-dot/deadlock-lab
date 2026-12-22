// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { csvEscape, logsToCsv, compareToCsv, downloadTextFile, buildReportHtml, printReport } from "./export";
import type { CompareEntry, LogEntry, RunMetrics, SimulationResult } from "../api/client";

function log(overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    tick: 1,
    type: "GRANT",
    process_id: "p1",
    resource_id: "r1",
    message: "p1 granted r1",
    ...overrides,
  };
}

function entry(overrides: Partial<CompareEntry> = {}): CompareEntry {
  return {
    algorithm: "wait_die",
    total_aborts: 2,
    avg_waiting_time: 1.5,
    max_waiting_time: 4,
    throughput: 0.25,
    makespan: 8,
    starvation_count: 0,
    avg_restarts: 1,
    total_deadlocks: 0,
    total_events: 42,
    stopped_reason: "completed",
    ...overrides,
  };
}

function result(): SimulationResult {
  return {
    simulation_id: "sim-1",
    algorithm: "wait_die",
    total_ticks: 4,
    total_events: 1,
    total_deadlocks: 0,
    deadlock_ticks: [],
    stopped_reason: "completed",
    logs: [log({ message: 'p1 said "go", now <fast>' })],
    snapshots: [],
    process_stats: {},
  };
}

const metrics: RunMetrics = {
  total_aborts: 0, avg_waiting_time: 0, max_waiting_time: 0, throughput: 0.25,
  makespan: 4, starvation_count: 0, avg_restarts: 0, total_deadlocks: 0, total_events: 1,
};

describe("csvEscape", () => {
  it("leaves plain values untouched and stringifies numbers", () => {
    expect(csvEscape("abc")).toBe("abc");
    expect(csvEscape(12)).toBe("12");
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(undefined)).toBe("");
  });

  it("quotes commas, quotes (doubled), and newlines", () => {
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
  });
});

describe("logsToCsv / compareToCsv", () => {
  it("emits a header plus one escaped row per log", () => {
    const csv = logsToCsv([log(), log({ tick: 2, type: "ABORT", resource_id: undefined, message: "x,y" })]);
    const lines = csv.split("\n");
    expect(lines[0]).toBe("tick,type,process_id,resource_id,message");
    expect(lines[1]).toBe("1,GRANT,p1,r1,p1 granted r1");
    expect(lines[2]).toBe('2,ABORT,p1,,"x,y"');
  });

  it("handles an empty log (header only)", () => {
    expect(logsToCsv([])).toBe("tick,type,process_id,resource_id,message");
  });

  it("serialises comparison rows with every metric column", () => {
    const csv = compareToCsv([entry(), entry({ algorithm: "no_wait", total_aborts: 9 })]);
    const lines = csv.split("\n");
    expect(lines[0]).toContain("algorithm,total_aborts");
    expect(lines[1]).toContain("wait_die,2,1.5");
    expect(lines[2]).toContain("no_wait,9");
  });
});

describe("downloadTextFile", () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:mock-url");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a blob URL, clicks a download anchor, then revokes", () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    downloadTextFile("logs.csv", "a,b\n1,2");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    const blob = (URL.createObjectURL as ReturnType<typeof vi.fn>).mock.calls[0][0] as Blob;
    expect(blob.type).toContain("text/csv");
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
  });
});

describe("print report (PDF via print dialog)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("builds escaped HTML containing metrics and log rows", () => {
    const html = buildReportHtml(result(), metrics);
    expect(html).toContain("wait_die");
    expect(html).toContain("total_aborts");
    expect(html).toContain("&lt;fast&gt;");
    expect(html).not.toContain("<fast>");
  });

  it("returns false when the popup is blocked", () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    expect(printReport(result(), metrics)).toBe(false);
  });

  it("writes the document and prints when allowed", () => {
    const fakeWindow = {
      document: { write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
    };
    vi.spyOn(window, "open").mockReturnValue(fakeWindow as unknown as Window);
    expect(printReport(result(), metrics)).toBe(true);
    expect(fakeWindow.document.write).toHaveBeenCalledTimes(1);
    expect(fakeWindow.print).toHaveBeenCalledTimes(1);
  });
});
