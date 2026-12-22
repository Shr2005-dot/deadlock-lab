// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { norm, compositeScores, bestReason, algorithmEvaluationReason } from "./ComparePage";
import type { CompareEntry } from "../api/client";

function entry(overrides: Partial<CompareEntry> = {}): CompareEntry {
  return {
    algorithm: "wait_die",
    total_aborts: 5,
    avg_waiting_time: 4,
    max_waiting_time: 10,
    throughput: 0.2,
    makespan: 50,
    starvation_count: 1,
    avg_restarts: 1,
    total_deadlocks: 0,
    total_events: 100,
    stopped_reason: "completed",
    ...overrides,
  };
}

describe("norm", () => {
  it("maps lower-is-better extremes to 100/0", () => {
    expect(norm(0, 0, 10, true)).toBe(100);
    expect(norm(10, 0, 10, true)).toBe(0);
    expect(norm(5, 0, 10, true)).toBe(50);
  });

  it("inverts for higher-is-better metrics", () => {
    expect(norm(0, 0, 10, false)).toBe(0);
    expect(norm(10, 0, 10, false)).toBe(100);
  });

  it("returns 100 on a zero range (everyone tied)", () => {
    expect(norm(7, 7, 7, true)).toBe(100);
    expect(norm(7, 7, 7, false)).toBe(100);
  });
});

describe("compositeScores", () => {
  it("ranks a dominating algorithm above a dominated one", () => {
    const good = entry({
      algorithm: "wound_wait",
      total_aborts: 0, avg_waiting_time: 1, throughput: 0.9, makespan: 10, starvation_count: 0,
    });
    const bad = entry({
      algorithm: "no_wait",
      total_aborts: 30, avg_waiting_time: 9, throughput: 0.1, makespan: 90, starvation_count: 4,
    });
    const scores = compositeScores([bad, good]);
    expect(scores.get("wound_wait")).toBeGreaterThan(scores.get("no_wait") ?? 0);
    expect(scores.get("wound_wait")).toBe(100);
  });

  it("ties identical metrics at equal scores", () => {
    const a = entry({ algorithm: "wait_die" });
    const b = entry({ algorithm: "no_wait" });
    const scores = compositeScores([a, b]);
    expect(scores.get("wait_die")).toBe(scores.get("no_wait"));
  });

  it("penalises an incomplete run against an identical completed one", () => {
    const done = entry({ algorithm: "wait_die", stopped_reason: "completed" });
    const stuck = entry({ algorithm: "no_wait", stopped_reason: "deadlock" });
    const scores = compositeScores([done, stuck]);
    expect(scores.get("wait_die") ?? 0).toBeGreaterThan(scores.get("no_wait") ?? -1);
  });
});

describe("bestReason", () => {
  it("names the winner with its standout fact", () => {
    const best = entry({ algorithm: "wound_wait", total_aborts: 0, throughput: 0.5 });
    const other = entry({ algorithm: "no_wait", total_aborts: 9, throughput: 0.1 });
    const reason = bestReason(best, [best, other], 1);
    expect(reason).toContain("Wound-Wait");
    expect(reason).toContain("zero deadlocks");
    expect(reason).toContain("fewest aborts (0)");
  });

  it("reports a full tie instead of crowning the first algorithm", () => {
    const a = entry({ algorithm: "wait_die" });
    const b = entry({ algorithm: "no_wait" });
    const reason = bestReason(a, [a, b], 2);
    expect(reason).toContain("All 2 algorithms tied");
  });

  it("reports a partial tie at the top", () => {
    const results = [entry({ algorithm: "wait_die" }), entry({ algorithm: "no_wait" }), entry({ algorithm: "hierarchical", total_aborts: 99 })];
    const reason = bestReason(results[0], results, 2);
    expect(reason).toContain("2 algorithms tied for best");
  });
});

describe("algorithmEvaluationReason", () => {
  it("explains why #1 ranked best and why runner-ups trailed", () => {
    const best = entry({ algorithm: "wound_wait", total_aborts: 0, avg_waiting_time: 1.5, throughput: 0.6, starvation_count: 0 });
    const second = entry({ algorithm: "wait_die", total_aborts: 5, avg_waiting_time: 4.0, throughput: 0.3, starvation_count: 1 });
    const dead = entry({ algorithm: "no_wait", stopped_reason: "deadlock", total_deadlocks: 1, throughput: 0 });

    const all = [best, second, dead];
    expect(algorithmEvaluationReason(best, best, all, 1, false)).toContain("Best (#1)");
    expect(algorithmEvaluationReason(second, best, all, 2, false)).toContain("Trailed #1");
    expect(algorithmEvaluationReason(dead, best, all, 3, false)).toContain("deadlock cycle");
  });
});
