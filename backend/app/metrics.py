"""Statistics and metrics computation using NumPy and Pandas.

Provides per-run metric computation and cross-algorithm comparison
for deadlock prevention simulations.
"""

from typing import Optional

import numpy as np
import pandas as pd

from app.models import (
    LogEntry,
    ProcessStats,
    SimulationConfig,
    SimulationResult,
    AlgorithmName,
)


def compute_metrics(result: SimulationResult) -> dict:
    """Compute per-run metrics from a :class:`SimulationResult`.

    Returns a dict with the following keys:

    * ``total_aborts`` — total number of abort events across all processes.
    * ``avg_waiting_time`` — mean wait ticks per process (0 if none waited).
    * ``max_waiting_time`` — maximum wait ticks observed for a single process.
    * ``throughput`` — finished processes divided by total ticks.
    * ``makespan`` — the tick at which the last process finished
      (or ``total_ticks`` if not all finished).
    * ``starvation_count`` — processes whose restart count exceeds the
      starvation threshold (default 3 restarts).
    * ``avg_restarts`` — mean number of restarts (aborts) per process.
    * ``total_deadlocks`` — total deadlocks detected during the run.
    * ``total_events`` — total number of logged events.
    """
    if not result.process_stats:
        return {
            "total_aborts": 0,
            "avg_waiting_time": 0.0,
            "max_waiting_time": 0,
            "throughput": 0.0,
            "makespan": 0,
            "starvation_count": 0,
            "avg_restarts": 0.0,
            "total_deadlocks": result.total_deadlocks,
            "total_events": result.total_events,
        }

    stats_list = list(result.process_stats.values())
    total_processes = len(stats_list)

    # Total aborts across all processes
    total_aborts = int(sum(s.aborts for s in stats_list))

    # Waiting time statistics
    wait_times = [s.total_wait_ticks for s in stats_list]
    avg_waiting_time = float(np.mean(wait_times)) if wait_times else 0.0
    max_waiting_time = int(np.max(wait_times)) if wait_times else 0

    # Throughput: finished processes / total ticks
    finished = sum(1 for s in stats_list if s.finished)
    throughput = float(finished / result.total_ticks) if result.total_ticks > 0 else 0.0

    # Makespan: tick when last process finished
    finish_ticks = [s.finish_tick for s in stats_list if s.finish_tick is not None]
    makespan = int(max(finish_ticks)) if finish_ticks else result.total_ticks

    # Starvation: processes with > 3 restarts (aborts)
    starvation_threshold = 3
    starvation_count = sum(1 for s in stats_list if s.aborts > starvation_threshold)

    # Average restarts per process
    avg_restarts = float(np.mean([s.aborts for s in stats_list])) if stats_list else 0.0

    return {
        "total_aborts": total_aborts,
        "avg_waiting_time": avg_waiting_time,
        "max_waiting_time": max_waiting_time,
        "throughput": throughput,
        "makespan": makespan,
        "starvation_count": starvation_count,
        "avg_restarts": avg_restarts,
        "total_deadlocks": result.total_deadlocks,
        "total_events": result.total_events,
    }


class MetricsComparator:
    """Runs the same workload on multiple algorithms and compares metrics."""

    def __init__(self, config: SimulationConfig, algorithm_names: list[str]) -> None:
        self.config = config
        self.algorithm_names = algorithm_names
        self.results: dict[str, SimulationResult] = {}
        self.metrics: dict[str, dict] = {}

    def run_all(self) -> dict[str, SimulationResult]:
        """Run the workload once per algorithm and store results."""
        from app.engine import SimulationEngine

        for name in self.algorithm_names:
            cfg = self.config.model_copy()
            cfg.algorithm = AlgorithmName(name)
            engine = SimulationEngine(cfg)
            self.results[name] = engine.run()
            self.metrics[name] = compute_metrics(self.results[name])
        return self.results

    def to_dataframe(self) -> pd.DataFrame:
        """Return comparison metrics as a Pandas DataFrame.

        Rows are algorithms, columns are metric names.
        """
        if not self.metrics:
            self.run_all()
        rows = []
        for name, m in self.metrics.items():
            row = {"algorithm": name}
            row.update(m)
            rows.append(row)
        return pd.DataFrame(rows)

    def to_json(self) -> str:
        """Return comparison metrics as a JSON string (records orientation)."""
        df = self.to_dataframe()
        return df.to_json(orient="records")