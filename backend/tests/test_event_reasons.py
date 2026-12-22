import pytest

from app.engine import SimulationEngine
from app.models import AlgorithmName, SimulationConfig


def simulate(algorithm, instances=1, **params):
    return SimulationEngine(SimulationConfig(
        processes=[
            dict(id=pid, name=pid, timestamp=i, arrival_tick=i, priority=i,
                 plan=[dict(resource_id="disk", hold_ticks=4 - i)])
            for i, pid in enumerate(["alpha", "beta"])
        ],
        resources=[dict(id="disk", name="Storage", instances=instances)],
        algorithm=algorithm, params=params, max_ticks=30,
    )).run()


@pytest.mark.parametrize("algorithm", list(AlgorithmName))
def test_capacity_reasons_follow_configuration(algorithm):
    shared = simulate(algorithm, 2)
    events = [e for e in shared.logs if e.process_id == "beta"]
    assert "Arrived at tick 1" in events[0].message
    assert "Storage" in events[0].message
    assert "1 of 2 free before, 0 after" in events[1].message
    assert shared.process_stats["beta"].grants_received == 1
    conflict = simulate(algorithm)
    decision = next(e for e in conflict.logs if e.process_id == "beta" and e.type != "REQUEST")
    assert "Held by alpha" in decision.message
    assert "0 of 1" in decision.message


def test_queue_and_release_timing():
    events = [e for e in simulate("wound_wait").logs if e.process_id == "beta"]
    assert "timestamp 1" in events[1].message
    assert "alpha released disk" in events[2].message
    assert "since tick 1" in events[2].message
    assert events[2].tick == 3
    assert events[3].tick == 6


def test_timeout_removes_waiter_before_release():
    result = simulate("timeout_based", timeout=2)
    assert not result.snapshots[2].waiting_processes
    assert not result.snapshots[2].request_edges
    assert next(e.tick for e in result.logs if e.type == "GRANT" and e.process_id == "beta") == 4
