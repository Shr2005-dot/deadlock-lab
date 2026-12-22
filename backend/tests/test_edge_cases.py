"""Edge-case tests: empty workloads, validation, equal timestamps,
single- vs multi-instance resources, and late arrivals.

These pin the behaviour probed during the coverage pass:
unknown resources / duplicate ids are rejected (422) instead of crashing
the engine, equal timestamps resolve deterministically without deadlock,
extra resource instances measurably reduce contention, and a process
that has not arrived yet does not trip false livelock detection.
"""

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.engine import SimulationEngine
from app.main import app
from app.metrics import compute_metrics
from app.models import (
    AlgorithmName,
    Process,
    Resource,
    SimulationConfig,
    Step,
)

client = TestClient(app)


def proc(pid, ts=0, plan=None, arrival=0, prio=0):
    return Process(
        id=pid, name=pid, priority=prio, timestamp=ts, arrival_tick=arrival,
        plan=[Step(resource_id="r1", hold_ticks=3)] if plan is None else plan,
    )


def res(rid="r1", instances=1, order=1):
    return Resource(id=rid, name=rid, instances=instances, order=order)


def run(processes, resources, algo="no_wait", max_ticks=200):
    cfg = SimulationConfig(
        processes=processes, resources=resources,
        algorithm=AlgorithmName(algo), max_ticks=max_ticks, seed=42,
    )
    return SimulationEngine(cfg).run()


# ---------------------------------------------------------------------------
# Empty workloads
# ---------------------------------------------------------------------------

def test_empty_workload_completes_with_zero_metrics():
    result = run([], [])
    assert result.stopped_reason == "completed"
    assert result.total_deadlocks == 0
    assert result.process_stats == {}
    metrics = compute_metrics(result)
    assert metrics["total_aborts"] == 0
    assert metrics["throughput"] == 0.0
    assert metrics["makespan"] == 0


def test_processes_with_empty_plans_finish_without_resources():
    result = run([proc("p1", plan=[])], [])
    assert result.stopped_reason == "completed"
    assert result.process_stats["p1"].finished is True


def test_empty_processes_with_resources_completes():
    result = run([], [res(), res("r2", order=2)])
    assert result.stopped_reason == "completed"


# ---------------------------------------------------------------------------
# Structural validation (was: KeyError crash / silent id collapse)
# ---------------------------------------------------------------------------

def test_unknown_resource_in_plan_rejected_by_model():
    with pytest.raises(ValidationError):
        SimulationConfig(
            processes=[proc("p1", plan=[Step(resource_id="nope", hold_ticks=1)])],
            resources=[res()], algorithm=AlgorithmName.NO_WAIT,
        )


def test_duplicate_process_ids_rejected():
    with pytest.raises(ValidationError):
        SimulationConfig(
            processes=[proc("p1"), proc("p1")], resources=[res()],
            algorithm=AlgorithmName.NO_WAIT,
        )


def test_duplicate_resource_ids_rejected():
    with pytest.raises(ValidationError):
        SimulationConfig(
            processes=[proc("p1")], resources=[res(), res()],
            algorithm=AlgorithmName.NO_WAIT,
        )


def test_api_rejects_unknown_resource_with_422_not_500():
    resp = client.post("/api/simulate", json={
        "processes": [{"id": "p1", "name": "P1", "priority": 0, "timestamp": 0,
                       "arrival_tick": 0,
                       "plan": [{"resource_id": "ghost", "hold_ticks": 1}]}],
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 1}],
        "algorithm": "no_wait", "max_ticks": 50,
    })
    assert resp.status_code == 422


def test_api_accepts_empty_workload():
    resp = client.post("/api/simulate", json={
        "processes": [], "resources": [], "algorithm": "wait_die", "max_ticks": 10,
    })
    assert resp.status_code == 200
    assert resp.json()["result"]["stopped_reason"] == "completed"


# ---------------------------------------------------------------------------
# Same timestamps
# ---------------------------------------------------------------------------

def test_same_timestamp_wait_die_completes_deterministically():
    procs = [proc("p1", ts=5), proc("p2", ts=5)]
    first = run(procs, [res()], "wait_die")
    second = run(procs, [res()], "wait_die")
    assert first.stopped_reason == "completed"
    assert all(s.finished for s in first.process_stats.values())
    # Equal-age requester "dies" and retries rather than waiting.
    assert first.process_stats["p2"].aborts > 0
    assert [l.model_dump() for l in first.logs] == [l.model_dump() for l in second.logs]


def test_same_timestamp_wound_wait_waits_instead_of_wounding():
    procs = [proc("p1", ts=5), proc("p2", ts=5)]
    result = run(procs, [res()], "wound_wait")
    assert result.stopped_reason == "completed"
    assert all(s.finished for s in result.process_stats.values())
    assert result.process_stats["p2"].preemptions == 0
    assert result.process_stats["p2"].aborts == 0


def test_same_timestamp_crossed_plans_still_complete():
    procs = [
        proc("p1", ts=5, plan=[Step(resource_id="r1", hold_ticks=3),
                               Step(resource_id="r2", hold_ticks=3)]),
        proc("p2", ts=5, plan=[Step(resource_id="r2", hold_ticks=3),
                               Step(resource_id="r1", hold_ticks=3)]),
    ]
    result = run(procs, [res(), res("r2", order=2)], "wait_die")
    assert result.total_deadlocks == 0
    assert all(s.finished for s in result.process_stats.values())


# ---------------------------------------------------------------------------
# Single- vs multi-instance resources
# ---------------------------------------------------------------------------

def test_extra_instance_reduces_aborts_and_makespan():
    procs = [proc("p1", ts=1), proc("p2", ts=2), proc("p3", ts=3)]
    single = compute_metrics(run(procs, [res(instances=1)], "wait_die"))
    multi = compute_metrics(run(procs, [res(instances=2)], "wait_die"))
    assert multi["total_aborts"] < single["total_aborts"]
    assert multi["makespan"] < single["makespan"]
    assert multi["throughput"] > single["throughput"]


def test_snapshot_nodes_record_instance_count():
    result = run([proc("p1")], [res(instances=3)], "no_wait")
    assert result.snapshots, "expected at least one snapshot"
    node = next(n for n in result.snapshots[0].rag_json["nodes"] if n["id"] == "r1")
    assert node["data"]["instances"] == 3


def test_same_resource_twice_in_plan_completes():
    plan = [Step(resource_id="r1", hold_ticks=2), Step(resource_id="r1", hold_ticks=2)]
    result = run([proc("p1", plan=plan), proc("p2")], [res()], "no_wait")
    assert result.stopped_reason == "completed"
    assert all(s.finished for s in result.process_stats.values())


# ---------------------------------------------------------------------------
# Late arrivals must not trip livelock detection
# ---------------------------------------------------------------------------

def test_late_arrival_within_budget_completes():
    result = run([proc("p1", arrival=30)], [res()], "no_wait", max_ticks=200)
    assert result.stopped_reason == "completed"
    assert result.process_stats["p1"].finished is True


def test_arrival_after_max_ticks_reports_max_ticks_not_livelock():
    result = run([proc("p1", arrival=500)], [res()], "no_wait", max_ticks=50)
    assert result.stopped_reason == "max_ticks"
    assert result.total_ticks == 50
    assert result.process_stats["p1"].finished is False


# ---------------------------------------------------------------------------
# Engine-level preemption (older process arrives after younger holds)
# ---------------------------------------------------------------------------

def test_wound_wait_preempts_younger_holder_through_engine():
    procs = [
        proc("young", ts=2, plan=[Step(resource_id="r1", hold_ticks=5)]),
        proc("old", ts=1, arrival=1, plan=[Step(resource_id="r1", hold_ticks=2)]),
    ]
    result = run(procs, [res()], "wound_wait", max_ticks=200)
    assert result.stopped_reason == "completed"
    assert result.process_stats["young"].preemptions >= 1
    assert all(s.finished for s in result.process_stats.values())


def test_resource_preemption_seizes_from_lower_priority_through_engine():
    procs = [
        proc("low", prio=1, plan=[Step(resource_id="r1", hold_ticks=5)]),
        proc("high", prio=10, arrival=1, plan=[Step(resource_id="r1", hold_ticks=2)]),
    ]
    # resource_preemption reads priorities from params.priorities when set.
    cfg = SimulationConfig(
        processes=procs, resources=[res()], algorithm=AlgorithmName.RESOURCE_PREEMPTION,
        max_ticks=200, seed=42,
        params={"priorities": {"low": 1, "high": 10}, "timeout": 2},
    )
    result = SimulationEngine(cfg).run()
    assert result.stopped_reason == "completed"
    assert all(s.finished for s in result.process_stats.values())

