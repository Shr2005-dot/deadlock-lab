"""MetricsComparator: multi-algorithm comparison helper tests."""

import json

from app.metrics import MetricsComparator
from app.models import (
    AlgorithmName,
    Process,
    Resource,
    SimulationConfig,
    Step,
)


def _config():
    return SimulationConfig(
        processes=[
            Process(id="p1", name="P1", timestamp=1, arrival_tick=0,
                    plan=[Step(resource_id="r1", hold_ticks=2)]),
            Process(id="p2", name="P2", timestamp=2, arrival_tick=0,
                    plan=[Step(resource_id="r1", hold_ticks=2)]),
        ],
        resources=[Resource(id="r1", name="R1", instances=1, order=1)],
        algorithm=AlgorithmName.WAIT_DIE,
        max_ticks=100,
        seed=7,
    )


def test_run_all_populates_results_and_metrics():
    comparator = MetricsComparator(_config(), ["wait_die", "no_wait"])
    results = comparator.run_all()
    assert set(results) == {"wait_die", "no_wait"}
    assert set(comparator.metrics) == {"wait_die", "no_wait"}
    for metrics in comparator.metrics.values():
        assert metrics["makespan"] > 0
        assert "total_aborts" in metrics


def test_to_dataframe_and_json_views():
    comparator = MetricsComparator(_config(), ["wait_die", "wound_wait"])
    df = comparator.to_dataframe()  # runs on demand when empty
    assert len(df) == 2
    assert {"algorithm", "total_aborts", "throughput"} <= set(df.columns)

    records = json.loads(comparator.to_json())
    assert {r["algorithm"] for r in records} == {"wait_die", "wound_wait"}
