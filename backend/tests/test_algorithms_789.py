"""Pytest tests for algorithms 7-9: Timeout-based, Randomized Backoff,
Resource Preemption."""

from app.algorithms.base import AlgorithmContext, Decision, DecisionType
from app.algorithms.randomized_backoff import RandomizedBackoffAlgorithm
from app.algorithms.resource_preemption import ResourcePreemptionAlgorithm
from app.algorithms.timeout_based import TimeoutBasedAlgorithm


def _ctx(holders=None, held=None, allocated=1, instances=1, rprio=0, hprio=0):
    if holders is None:
        holders = ["p2"]
    if held is None:
        held = []
    return AlgorithmContext(
        tick=0, requesting_process_id="p1", requested_resource_id="r1",
        requester_timestamp=0, requester_priority=rprio, current_holders=holders,
        requester_held_resources=held, resource_instances=instances,
        resource_allocated_count=allocated,
        holder_timestamps={"p2": 0}, holder_priorities={"p2": hprio},
    )

def test_timeout_based_waits_before_timeout():
    alg = TimeoutBasedAlgorithm(seed=42, params={"timeout": 5})
    for _ in range(3):
        assert alg.on_tick(0, {"p1": "r1"}) == []
    assert alg.on_request(_ctx()).type == DecisionType.WAIT


def test_timeout_based_aborts_after_timeout():
    alg = TimeoutBasedAlgorithm(seed=42, params={"timeout": 3})
    to_abort = []
    for t in range(3):
        to_abort += alg.on_tick(t, {"p1": "r1"})
    assert "p1" in to_abort


def test_timeout_based_grants_when_free():
    alg = TimeoutBasedAlgorithm(seed=42, params={"timeout": 5})
    c = _ctx(holders=[], allocated=0, hprio=0)
    assert alg.on_request(c).type == DecisionType.GRANT


def test_randomized_backoff_aborts_on_conflict():
    alg = RandomizedBackoffAlgorithm(seed=42, params={"backoff_min": 1, "backoff_max": 5})
    assert alg.on_request(_ctx()).type == DecisionType.ABORT


def test_randomized_backoff_grants_when_free():
    alg = RandomizedBackoffAlgorithm(seed=42)
    c = _ctx(holders=[], allocated=0, hprio=0)
    assert alg.on_request(c).type == DecisionType.GRANT


def test_randomized_backoff_deterministic_seed():
    alg1 = RandomizedBackoffAlgorithm(seed=42)
    alg2 = RandomizedBackoffAlgorithm(seed=42)
    assert alg1.backoff_for("p1", 0) == alg2.backoff_for("p1", 0)


def test_resource_preemption_higher_priority_preempts():
    alg = ResourcePreemptionAlgorithm(seed=42, params={"priorities": {"p1": 10, "p2": 1}})
    c = _ctx(rprio=10, hprio=1)
    decision = alg.on_request(c)
    assert decision.type == DecisionType.PREEMPT
    assert decision.victim_id == "p2"


def test_resource_preemption_lower_priority_waits():
    alg = ResourcePreemptionAlgorithm(seed=42, params={"priorities": {"p1": 1, "p2": 10}})
    c = _ctx(rprio=1, hprio=10)
    assert alg.on_request(c).type == DecisionType.WAIT


def test_resource_preemption_grants_when_free():
    alg = ResourcePreemptionAlgorithm(seed=42, params={"priorities": {"p1": 1, "p2": 10}})
    c = _ctx(holders=[], allocated=0, hprio=0)
    assert alg.on_request(c).type == DecisionType.GRANT


def test_resource_preemption_aging():
    alg = ResourcePreemptionAlgorithm(
        seed=42,
        params={"priorities": {"p1": 1, "p2": 10}, "aging_enabled": True, "aging_threshold": 2},
    )
    c = _ctx(rprio=1, hprio=10)
    for _ in range(15):
        alg.on_tick(0, {"p1": "r1"})
    decision = alg.on_request(c)
    assert decision.type == DecisionType.PREEMPT
    assert decision.victim_id == "p2"