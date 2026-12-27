"use client";

import * as React from "react";
import { Header } from "./Header";
import { useSimStore } from "../../store/simStore";
import { SimulatorPage } from "../../pages/SimulatorPage";
import { ComparePage } from "../../pages/ComparePage";
import { ParametersPage } from "../../pages/ParametersPage";
import { LearnPage } from "../../pages/LearnPage";
import { ErrorBoundary } from "../ErrorBoundary";
import { cn } from "../../lib/utils";

const VIEW_TITLES: Record<string, string> = {
  simulator: "Simulator",
  compare: "Compare",
  parameters: "Parameters",
  learn: "Learn",
};

export function Layout() {
  const { view } = useSimStore();

  return (
    <div
      className={cn(
        "min-h-screen flex flex-col bg-background text-foreground font-sans antialiased",
        view === "simulator" && "lg:h-screen lg:overflow-hidden"
      )}
    >
      <Header />
      <main
        className={cn(
          "flex-1 min-h-0 p-3 lg:p-3.5",
          view === "simulator"
            ? "lg:overflow-hidden flex flex-col"
            : "overflow-auto"
        )}
      >
        <div
          className={cn(
            view === "simulator"
              ? "flex-1 min-h-0 flex flex-col"
              : "max-w-7xl mx-auto w-full"
          )}
        >
          {/* Keyed by view: switching pages resets a crashed boundary. */}
          <ErrorBoundary key={view} fallbackTitle={VIEW_TITLES[view] ?? "This view"}>
            {view === "compare" ? (
              <ComparePage />
            ) : view === "parameters" ? (
              <ParametersPage />
            ) : view === "learn" ? (
              <LearnPage />
            ) : (
              <SimulatorPage />
            )}
          </ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
