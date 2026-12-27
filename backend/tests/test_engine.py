"""Pytest tests for the simulation engine using a dummy grant-if-free algorithm."""

from typing import Dict, List

import pytest

from app.models import (
    SimulationConfig,
    Process,
    Resource,
    Step,
    AlgorithmName,
    EventType,
)
from app.engine import SimulationEngine
from app.algorithms.base import (
    BaseDeadlockAlgorithm,
    Decision,
    DecisionType,
    AlgorithmContext,
)


class GrantIfFreeAlgorithm(BaseDeadlockAlgorithm):
    """Dummy algorithm: grants a request if the resource has free instances,
    otherwise tells the process to wait. Never aborts or preempts."""

    name = "grant_if_free"
    description = "Grants if resource has free instances, otherwise waits."
    breaks_coffman_condition = "None"

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        if ctx.resource_allocated_count < ctx.resource_instances:
            return Decision(type=DecisionType.GRANT, message="free")
        return Decision(type=DecisionType.WAIT, message="full")

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        return []


def make_config() -> SimulationConfig:
    return SimulationConfig(
        processes=[
            Process(
                id="p1",
                name="P1",
                priority=0,
                timestamp=0,
                arrival_tick=0,
                plan=[Step(resource_id="r1", hold_ticks=2)],
            ),
            Process(
                id="p2",
                name="P2",
                priority=0,
                timestamp=0,
                arrival_tick=0,
                plan=[Step(resource_id="r1", hold_ticks=2)],
            ),
        ],
        resources=[
            Resource(id="r1", name="R1", instances=1, order=0),
        ],
        algorithm=AlgorithmName.WAIT_DIE,
        max_ticks=50,
        seed=42,
    )

def test_engine_runs_and_completes():
    """Both processes should finish with grant-if-free on a single-instance resource."""
    config = make_config()
    engine = SimulationEngine(config)
    engine.algorithm = GrantIfFreeAlgorithm(seed=42)
    result = engine.run()

    assert result.stopped_reason == "completed"
    assert all(s.finished for s in result.process_stats.values())
    assert result.total_deadlocks == 0


def test_engine_records_logs():
    """Logs should contain REQUEST, GRANT, RELEASE, and FINISH events."""
    config = make_config()
    engine = SimulationEngine(config)
    engine.algorithm = GrantIfFreeAlgorithm(seed=42)
    result = engine.run()

    event_types = {e.type for e in result.logs}
    assert EventType.REQUEST in event_types
    assert EventType.GRANT in event_types
    assert EventType.RELEASE in event_types
    assert EventType.FINISH in event_types


def test_engine_records_snapshots():
    """A snapshot should be recorded every tick."""
    config = make_config()
    engine = SimulationEngine(config)
    engine.algorithm = GrantIfFreeAlgorithm(seed=42)
    result = engine.run()

    assert len(result.snapshots) == result.total_ticks
    for snap in result.snapshots:
        assert snap.tick >= 0
        assert isinstance(snap.nodes, list)
        assert isinstance(snap.request_edges, list)
        assert isinstance(snap.hold_edges, list)


def test_determinism_with_seed():
    """Two runs with the same seed should produce identical results."""
    config1 = make_config()
    config2 = make_config()

    engine1 = SimulationEngine(config1)
    engine1.algorithm = GrantIfFreeAlgorithm(seed=42)
    result1 = engine1.run()

    engine2 = SimulationEngine(config2)
    engine2.algorithm = GrantIfFreeAlgorithm(seed=42)
    result2 = engine2.run()

    assert result1.simulation_id != result2.simulation_id
    assert result1.total_ticks == result2.total_ticks
    assert result1.stopped_reason == result2.stopped_reason
    assert result1.total_events == result2.total_events
    assert [e.type for e in result1.logs] == [e.type for e in result2.logs]


def test_per_process_stats():
    """Each process should have stats tracking requests, grants, and completion."""
    config = make_config()
    engine = SimulationEngine(config)
    engine.algorithm = GrantIfFreeAlgorithm(seed=42)
    result = engine.run()

    p1_stats = result.process_stats["p1"]
    p2_stats = result.process_stats["p2"]

    assert p1_stats.finished is True
    assert p2_stats.finished is True
    assert p1_stats.requests_made >= 1
    assert p2_stats.requests_made >= 1
    assert p1_stats.grants_received >= 1
    assert p2_stats.grants_received >= 1


def test_process_with_arrival_tick():
    """A process arriving later should not execute before its arrival_tick."""
    config = SimulationConfig(
        processes=[
            Process(
                id="p1",
                name="P1",
                timestamp=0,
                arrival_tick=0,
                plan=[Step(resource_id="r1", hold_ticks=1)],
            ),
            Process(
                id="p2",
                name="P2",
                timestamp=1,
                arrival_tick=10,
                plan=[Step(resource_id="r1", hold_ticks=1)],
            ),
        ],
        resources=[Resource(id="r1", name="R1", instances=1, order=0)],
        algorithm=AlgorithmName.WAIT_DIE,
        max_ticks=50,
        seed=42,
    )
    engine = SimulationEngine(config)
    engine.algorithm = GrantIfFreeAlgorithm(seed=42)
    result = engine.run()

    assert result.stopped_reason == "completed"
    assert result.process_stats["p2"].finished is True
    assert result.process_stats["p2"].finish_tick is not None
    assert result.process_stats["p2"].finish_tick >= 10


def test_no_deadlock_with_grant_if_free():
    """Grant-if-free should never produce a deadlock on non-circular plans."""
    config = SimulationConfig(
        processes=[
            Process(
                id="p1",
                name="P1",
                timestamp=0,
                arrival_tick=0,
                plan=[Step(resource_id="r1", hold_ticks=1), Step(resource_id="r2", hold_ticks=1)],
            ),
            Process(
                id="p2",
                name="P2",
                timestamp=0,
                arrival_tick=0,
                plan=[Step(resource_id="r2", hold_ticks=1), Step(resource_id="r1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="r1", name="R1", instances=1, order=0),
            Resource(id="r2", name="R2", instances=1, order=0),
        ],
        algorithm=AlgorithmName.WAIT_DIE,
        max_ticks=100,
        seed=42,
    )
    engine = SimulationEngine(config)
    engine.algorithm = GrantIfFreeAlgorithm(seed=42)
    result = engine.run()

    assert result.stopped_reason in ("completed", "max_ticks", "livelock")
    assert result.total_deadlocks == 0


@pytest.mark.parametrize("algorithm", list(AlgorithmName))
def test_hold_ticks_held_for_full_duration_across_all_algorithms(algorithm):
    """A process with hold_ticks=2 must hold the resource for both tick 0 and tick 1
    before releasing at tick 2, blocking other contenders for the full duration."""
    config = SimulationConfig(
        processes=[
            Process(
                id="p1",
                name="P1",
                priority=1,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="r1", hold_ticks=2)],
            ),
            Process(
                id="p2",
                name="P2",
                priority=1,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="r1", hold_ticks=2)],
            ),
        ],
        resources=[Resource(id="r1", name="R1", instances=1, order=1)],
        algorithm=algorithm,
        max_ticks=50,
        seed=42,
    )
    result = SimulationEngine(config).run()
    assert result.stopped_reason == "completed", algorithm
    assert result.total_deadlocks == 0, algorithm

    # Tick 0 and Tick 1 must both show p1 holding r1, and NOT p2.
    for t in (0, 1):
        snap = result.snapshots[t]
        holders = {e["to"] for e in snap.hold_edges if e["from"] == "r1"}
        assert holders == {"p1"}, f"{algorithm} tick {t}: expected p1 holding r1, got {holders}"

    # Release of r1 by p1 must happen at tick 2 (after 2 full ticks: 0 and 1).
    p1_release = next(
        e for e in result.logs if e.process_id == "p1" and e.resource_id == "r1" and e.type == EventType.RELEASE
    )
    assert p1_release.tick == 2, f"{algorithm}: expected release at tick 2, got {p1_release.tick}"


def test_timeout_abort_clears_rag_request_edge_and_wait_queue():
    """When a waiting process times out and aborts, its RAG request edge and
    wait queue entry must be removed in that exact tick's snapshot."""
    from app.models import SimulationParams

    config = SimulationConfig(
        processes=[
            Process(
                id="P1",
                name="Long Sync",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=3)],
            ),
            Process(
                id="P2",
                name="Quick Ping",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[Resource(id="R1", name="Network", instances=1, order=1)],
        algorithm=AlgorithmName.TIMEOUT_BASED,
        max_ticks=20,
        seed=42,
        params=SimulationParams(timeout=2),
    )
    result = SimulationEngine(config).run()
    assert result.stopped_reason == "completed"

    abort_event = next(
        e for e in result.logs if e.process_id == "P2" and e.type == EventType.ABORT
    )
    snap = result.snapshots[abort_event.tick]
    assert "P2" not in snap.waiting_processes
    assert not any(e["from"] == "P2" for e in snap.request_edges)
    # P1 must still be holding R1 at the timeout tick (tick 1)
    assert any(e["from"] == "R1" and e["to"] == "P1" for e in snap.hold_edges)


def test_conservative_2pl_never_holds_partial_lock_set():
    """P1 holds {R1, R2}. P2 requests FREE R3 first while needing {R3, R2}.
    Conservative 2PL must hold P2 waiting with NOTHING held until both are free."""
    config = SimulationConfig(
        processes=[
            Process(
                id="P1", name="Transfer TX", priority=0, timestamp=1, arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2), Step(resource_id="R2", hold_ticks=2)],
            ),
            Process(
                id="P2", name="Audit TX", priority=0, timestamp=2, arrival_tick=0,
                plan=[Step(resource_id="R3", hold_ticks=1), Step(resource_id="R2", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Account DB", instances=1, order=0),
            Resource(id="R2", name="Ledger Log", instances=1, order=0),
            Resource(id="R3", name="Audit Cache", instances=1, order=0),
        ],
        algorithm=AlgorithmName.CONSERVATIVE_2PL,
        max_ticks=20,
        seed=42,
    )
    result = SimulationEngine(config).run()
    assert result.stopped_reason == "completed"
    assert result.total_deadlocks == 0

    # Tick 0 & 1: P1 holds BOTH R1 and R2; P2 holds NOTHING and waits for R3.
    for t in (0, 1):
        snap = result.snapshots[t]
        p1_held = {e["from"] for e in snap.hold_edges if e["to"] == "P1"}
        p2_held = {e["from"] for e in snap.hold_edges if e["to"] == "P2"}
        assert p1_held == {"R1", "R2"}
        assert p2_held == set()
        assert "P2" in snap.waiting_processes

    # Tick 2: P1 released both; P2 now holds BOTH R3 and R2 atomically.
    snap2 = result.snapshots[2]
    p2_held_2 = {e["from"] for e in snap2.hold_edges if e["to"] == "P2"}
    assert p2_held_2 == {"R2", "R3"}


def test_havenders_request_all_and_release_on_deny_never_holds_partial():
    """With Request All + Release on Deny, P2 requesting FREE R3 when R2 is busy
    must abort holding nothing, then acquire {R3, R2} atomically on retry."""
    from app.models import SimulationParams

    config = SimulationConfig(
        processes=[
            Process(
                id="P1", name="Mount Task", priority=0, timestamp=1, arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2), Step(resource_id="R2", hold_ticks=2)],
            ),
            Process(
                id="P2", name="Sync Task", priority=0, timestamp=2, arrival_tick=0,
                plan=[Step(resource_id="R3", hold_ticks=1), Step(resource_id="R2", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Disk", instances=1, order=0),
            Resource(id="R2", name="Buffer", instances=1, order=0),
            Resource(id="R3", name="Cache", instances=1, order=0),
        ],
        algorithm=AlgorithmName.HAVENDERS,
        max_ticks=20,
        seed=42,
        params=SimulationParams(
            havender_request_all=True,
            havender_release_on_deny=True,
            havender_ascending_order=False,
        ),
    )
    result = SimulationEngine(config).run()
    assert result.stopped_reason == "completed"
    assert result.total_deadlocks == 0

    snap0 = result.snapshots[0]
    assert {e["from"] for e in snap0.hold_edges if e["to"] == "P1"} == {"R1", "R2"}
    assert {e["from"] for e in snap0.hold_edges if e["to"] == "P2"} == set()
    abort_evt = next(e for e in result.logs if e.process_id == "P2" and e.type == EventType.ABORT)
    assert "R2 busy" in abort_evt.message