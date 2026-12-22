// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { LearnPage } from "./LearnPage";

beforeAll(() => {
  // framer-motion's whileInView needs IntersectionObserver + ResizeObserver,
  // neither of which jsdom provides.
  class IOStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  (globalThis as Record<string, unknown>).IntersectionObserver = IOStub;
  (globalThis as Record<string, unknown>).ResizeObserver = IOStub;
  // framer-motion calls window.scrollTo during unit conversion; jsdom
  // only logs a not-implemented error, so stub it to keep output clean.
  window.scrollTo = () => {};
});

afterEach(() => cleanup());

const ALGORITHM_NAMES = [
  "Wait-Die", "Wound-Wait", "No-Wait", "Conservative 2PL", "Hierarchical Locking",
  "HaVenders", "Timeout-Based", "Randomized Backoff", "Resource Preemption",
];

describe("LearnPage", () => {
  it("renders all four Coffman condition cards", () => {
    render(<LearnPage />);
    expect(screen.getByText("The Four Coffman Conditions")).toBeTruthy();
    for (const name of ["Mutual Exclusion", "Hold and Wait", "No Preemption", "Circular Wait"]) {
      // Condition names also appear as algorithm "breaks" badges.
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
  });

  it("renders cards for all 9 algorithms with their Coffman condition", () => {
    render(<LearnPage />);
    for (const name of ALGORITHM_NAMES) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    // At least one algorithm must advertise breaking Hold and Wait, one Circular Wait.
    expect(screen.getAllByText("Hold and Wait").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Circular Wait").length).toBeGreaterThan(1);
  });

  it("expands an algorithm card to reveal pros, cons and the example", () => {
    render(<LearnPage />);
    expect(screen.queryByText("Oldest processes never wait")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Expand Wound-Wait" }));
    // Wait-Die starts expanded by default, so two Pros/Cons blocks exist now.
    expect(screen.getAllByText("Pros")).toHaveLength(2);
    expect(screen.getByText("Oldest processes never wait")).toBeTruthy();
    expect(screen.getAllByText("Cons")).toHaveLength(2);
    expect(screen.getByText(/P1 \(ts=1\) requests R1 held by P2/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Collapse Wound-Wait" })).toBeTruthy();
  });

  it("filtering by a Coffman condition announces matching algorithms", () => {
    render(<LearnPage />);
    // First match in DOM order is the Coffman condition card heading.
    fireEvent.click(screen.getAllByText("Circular Wait")[0]);
    // Hierarchical + HaVender's break Circular Wait.
    expect(screen.getByText(/2 algorithms break this/)).toBeTruthy();
    expect(screen.getByText(/are highlighted; others are dimmed/)).toBeTruthy();
  });
});
