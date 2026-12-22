"""Pytest tests for algorithms 4-6: Conservative 2PL, Hierarchical, Havender's."""

from app.algorithms.base import AlgorithmContext, Decision, DecisionType
from app.algorithms.conservative_2pl import Conservative2PLAlgorithm
from app.algorithms.havenders import HavendersAlgorithm
from app.algorithms.hierarchical import HierarchicalAlgorithm


def _ctx_full():
    return AlgorithmContext(
        tick=5,
        requesting_process_id="p1",
        requested_resource_id="r1",
        requester_timestamp=0,
        requester_priority=0,
        current_holders=["p2"],
        requester_held_resources=[],
        resource_instances=1,
        resource_allocated_count=1,
        holder_timestamps={"p2": 0},
        planned_resources=["r1", "r2"],
        resource_orders={"r1": 0, "r2": 1},
    )


def _ctx_free():
    return AlgorithmContext(
        tick=5,
        requesting_process_id="p1",
        requested_resource_id="r1",
        requester_timestamp=0,
        requester_priority=0,
        current_holders=[],
        requester_held_resources=[],
        resource_instances=1,
        resource_allocated_count=0,
        holder_timestamps={},
        planned_resources=["r1", "r2"],
        resource_orders={"r1": 0, "r2": 1},
    )

def test_conservative_2pl_waits_holding_nothing():
    alg = Conservative2PLAlgorithm(seed=42)
    ctx = _ctx_full()
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.WAIT


def test_conservative_2pl_grants_when_all_free():
    alg = Conservative2PLAlgorithm(seed=42)
    ctx = _ctx_free()
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.GRANT


def test_conservative_2pl_grants_subsequent():
    alg = Conservative2PLAlgorithm(seed=42)
    ctx = _ctx_full()
    ctx.requester_held_resources = ["r1"]
    ctx.requested_resource_id = "r2"
    ctx.resource_allocated_count = 0
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.GRANT

def test_hierarchical_order_violation_aborts():
    alg = HierarchicalAlgorithm(seed=42)
    ctx = AlgorithmContext(
        tick=5,
        requesting_process_id="p1",
        requested_resource_id="r1",
        requester_timestamp=0,
        requester_priority=0,
        current_holders=["p2"],
        requester_held_resources=["r2"],
        resource_instances=1,
        resource_allocated_count=1,
        holder_timestamps={"p2": 0},
        planned_resources=["r2", "r1"],
        resource_orders={"r1": 0, "r2": 1},
    )
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.ABORT
    assert "order violation" in decision.message


def test_hierarchical_ascending_ok():
    alg = HierarchicalAlgorithm(seed=42)
    ctx = AlgorithmContext(
        tick=5,
        requesting_process_id="p1",
        requested_resource_id="r2",
        requester_timestamp=0,
        requester_priority=0,
        current_holders=[],
        requester_held_resources=["r1"],
        resource_instances=1,
        resource_allocated_count=0,
        holder_timestamps={},
        planned_resources=["r1", "r2"],
        resource_orders={"r1": 0, "r2": 1},
    )

def test_havender_rule_a_request_all_waits():
    alg = HavendersAlgorithm(
        seed=42,
        params={"havender_request_all": True},
    )
    ctx = _ctx_full()
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.WAIT


def test_havender_rule_b_release_on_deny_aborts():
    alg = HavendersAlgorithm(
        seed=42,
        params={"havender_release_on_deny": True},
    )
    ctx = _ctx_full()
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.ABORT


def test_havender_rule_c_ascending_order_aborts():
    alg = HavendersAlgorithm(
        seed=42,
        params={"havender_ascending_order": True},
    )
    ctx = AlgorithmContext(
        tick=5,
        requesting_process_id="p1",
        requested_resource_id="r1",
        requester_timestamp=0,
        requester_priority=0,
        current_holders=["p2"],
        requester_held_resources=["r2"],
        resource_instances=1,
        resource_allocated_count=1,
        holder_timestamps={"p2": 0},
        planned_resources=["r2", "r1"],
        resource_orders={"r1": 0, "r2": 1},
    )
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.ABORT
    assert "order violation" in decision.message


def test_havender_all_rules_combined():
    alg = HavendersAlgorithm(
        seed=42,
        params={
            "havender_request_all": True,
            "havender_release_on_deny": True,
            "havender_ascending_order": True,
        },
    )
    ctx = AlgorithmContext(
        tick=5,
        requesting_process_id="p1",
        requested_resource_id="r1",
        requester_timestamp=0,
        requester_priority=0,
        current_holders=["p2"],
        requester_held_resources=["r2"],
        resource_instances=1,
        resource_allocated_count=1,
        holder_timestamps={"p2": 0},
        planned_resources=["r2", "r1"],
        resource_orders={"r1": 0, "r2": 1},
    )
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.ABORT
    assert "order violation" in decision.message


def test_havender_no_rules_default_behavior():
    alg = HavendersAlgorithm(seed=42, params={})
    ctx = _ctx_free()
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.GRANT
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.GRANT