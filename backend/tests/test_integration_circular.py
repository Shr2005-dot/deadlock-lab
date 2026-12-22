"""Integration test: 4-process/4-resource circular workload through all 9
algorithms. Asserts none end in deadlock."""

from app.algorithms.base import ALGORITHM_REGISTRY
from app.engine import SimulationEngine
from app.models import (
    AlgorithmName,
    Process,
    Resource,
    Step,
    SimulationConfig,
    SimulationParams,
)


def _make_circular_config(algorithm: str, seed: int = 42, **params) -> SimulationConfig:
    """Build a 4-process/4-resource circular workload.

    p1 holds r1 wants r2; p2 holds r2 wants r3; p3 holds r3 wants r4;
    p4 holds r4 wants r1 — classic circular wait that deadlocks without
    prevention.
    """
    processes = [
        Process(
            id="p1", name="P1", priority=0, timestamp=0, arrival_tick=0,
            plan=[Step(resource_id="r1", hold_ticks=3), Step(resource_id="r2", hold_ticks=3)],
        ),
        Process(
            id="p2", name="P2", priority=0, timestamp=1, arrival_tick=0,
            plan=[Step(resource_id="r2", hold_ticks=3), Step(resource_id="r3", hold_ticks=3)],
        ),
        Process(
            id="p3", name="P3", priority=0, timestamp=2, arrival_tick=0,
            plan=[Step(resource_id="r3", hold_ticks=3), Step(resource_id="r4", hold_ticks=3)],
        ),
        Process(
            id="p4", name="P4", priority=0, timestamp=3, arrival_tick=0,
            plan=[Step(resource_id="r4", hold_ticks=3), Step(resource_id="r1", hold_ticks=3)],
        ),
    ]
    resources = [
        Resource(id="r1", name="R1", instances=1, order=0),
        Resource(id="r2", name="R2", instances=1, order=1),
        Resource(id="r3", name="R3", instances=1, order=2),
        Resource(id="r4", name="R4", instances=1, order=3),
    ]
    return SimulationConfig(
        processes=processes,
        resources=resources,
        algorithm=AlgorithmName(algorithm),
        max_ticks=500,
        seed=seed,
        params=SimulationParams(**params),
    )


def test_all_algorithms_prevent_deadlock_on_circular_workload():
    """Run the circular workload through all 9 algorithms; none end in deadlock."""
    algorithms = [
        "wait_die", "wound_wait", "no_wait", "conservative_2pl",
        "hierarchical", "havenders", "timeout_based",
        "randomized_backoff", "resource_preemption",
    ]

    for algo_name in algorithms:
        if algo_name == "timeout_based":
            config = _make_circular_config(algo_name, seed=42, timeout=5)
        elif algo_name == "randomized_backoff":
            config = _make_circular_config(algo_name, seed=42, backoff_min=1, backoff_max=5)
        elif algo_name == "resource_preemption":
            config = _make_circular_config(
                algo_name, seed=42,
                priorities={"p1": 0, "p2": 0, "p3": 0, "p4": 0},
                aging_enabled=True, aging_threshold=10,
            )
        elif algo_name == "havenders":
            config = _make_circular_config(
                algo_name, seed=42,
                havender_request_all=True,
                havender_release_on_deny=True,
                havender_ascending_order=True,
            )
        else:
            config = _make_circular_config(algo_name, seed=42)

        engine = SimulationEngine(config)
        result = engine.run()

        assert result.stopped_reason != "deadlock", (
            f"Algorithm {algo_name} ended in deadlock on circular workload!"
        )
        assert result.total_deadlocks == 0, (
            f"Algorithm {algo_name} detected {result.total_deadlocks} deadlocks!"
        )
        assert all(s.finished for s in result.process_stats.values()), (
            f"Algorithm {algo_name} did not finish all processes: "
            f"{[(pid, s.finished) for pid, s in result.process_stats.items()]}"
        )


def test_algorithm_registry_has_all_nine():
    """ALGORITHM_REGISTRY must contain all 9 algorithm names."""
    expected = {
        "wait_die", "wound_wait", "no_wait", "conservative_2pl",
        "hierarchical", "havenders", "timeout_based",
        "randomized_backoff", "resource_preemption",
    }
    assert set(ALGORITHM_REGISTRY.keys()) == expected


def test_registry_metadata_fields():
    """Each registered algorithm must have name, description, breaks_coffman_condition."""
    for name, cls in ALGORITHM_REGISTRY.items():
        assert cls.name == name
        assert isinstance(cls.description, str) and len(cls.description) > 0
        assert isinstance(cls.breaks_coffman_condition, str) and len(cls.breaks_coffman_condition) > 0