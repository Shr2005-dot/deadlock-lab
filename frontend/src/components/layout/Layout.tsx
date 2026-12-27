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
    <div className="min-h-screen flex flex-col bg-background text-foreground font-sans antialiased">
      <Header />
      <main
        className={cn(
          "flex-1 min-h-0 p-2.5 sm:p-3 lg:p-3.5 overflow-y-auto overflow-x-hidden",
          view === "simulator" && "pb-16 lg:pb-24"
        )}
      >
        <div
          className={cn(
            view === "simulator"
              ? "flex flex-col"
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
