// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ErrorBoundary } from "./ErrorBoundary";

afterEach(() => cleanup());

function Bomb({ message }: { message: string }): never {
  throw new Error(message);
}

describe("ErrorBoundary", () => {
  it("renders children when nothing throws", () => {
    render(
      <ErrorBoundary fallbackTitle="Simulator">
        <div>healthy child</div>
      </ErrorBoundary>
    );
    expect(screen.getByText("healthy child")).toBeTruthy();
  });

  it("shows a labelled fallback with the error message on crash", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary fallbackTitle="Simulator">
        <Bomb message="canvas exploded" />
      </ErrorBoundary>
    );
    expect(screen.getByText(/Simulator hit an unexpected error/)).toBeTruthy();
    expect(screen.getByText("canvas exploded")).toBeTruthy();
    expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy();
    errSpy.mockRestore();
  });

  it("recovers when children stop throwing after Try again", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;
    function Flaky() {
      if (shouldThrow) throw new Error("first render fails");
      return <div>recovered content</div>;
    }
    render(
      <ErrorBoundary fallbackTitle="Learn">
        <Flaky />
      </ErrorBoundary>
    );
    expect(screen.getByText("first render fails")).toBeTruthy();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(screen.getByText("recovered content")).toBeTruthy();
    errSpy.mockRestore();
  });
});
