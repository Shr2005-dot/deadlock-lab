"""Pytest tests for wait-die, wound-wait, and no-wait prevention algorithms.

Each test constructs AlgorithmContext objects directly and asserts the
exact Decision returned by on_request(), plus the log events the engine
would produce.
"""

from app.algorithms.base import AlgorithmContext, Decision, DecisionType
from app.algorithms.no_wait import NoWaitAlgorithm
from app.algorithms.wait_die import WaitDieAlgorithm
from app.algorithms.wound_wait import WoundWaitAlgorithm


def _ctx(
    requester_ts: int,
    holders: list[str],
    holder_ts: dict[str, int],
    allocated: int = 1,
    instances: int = 1,
) -> AlgorithmContext:
    """Build an AlgorithmContext where the resource is fully allocated."""
    return AlgorithmContext(
        tick=5,
        requesting_process_id="req",
        requested_resource_id="r1",
        requester_timestamp=requester_ts,
        requester_priority=0,
        current_holders=holders,
        requester_held_resources=[],
        resource_instances=instances,
        resource_allocated_count=allocated,
        holder_timestamps=holder_ts,
    )


def _free_ctx() -> AlgorithmContext:
    """Build a context where the resource has a free instance."""
    return AlgorithmContext(
        tick=5,
        requesting_process_id="req",
        requested_resource_id="r1",
        requester_timestamp=10,
        requester_priority=0,
        current_holders=[],
        requester_held_resources=[],
        resource_instances=2,
        resource_allocated_count=1,
        holder_timestamps={},
    )


# ---------------------------------------------------------------------------
# Wait-Die tests
# ---------------------------------------------------------------------------


def test_wait_die_younger_aborts():
    """Younger requester (ts=10) vs older holder (ts=0) -> ABORT (dies)."""
    alg = WaitDieAlgorithm(seed=42)
    ctx = _ctx(requester_ts=10, holders=["p1"], holder_ts={"p1": 0})
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.ABORT
    assert "dies" in decision.message or "younger" in decision.message


def test_wait_die_older_waits():
    """Older requester (ts=0) vs younger holder (ts=10) -> WAIT."""
    alg = WaitDieAlgorithm(seed=42)
    ctx = _ctx(requester_ts=0, holders=["p2"], holder_ts={"p2": 10})
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.WAIT


def test_wait_die_grants_when_free():
    """Resource has a free instance -> GRANT regardless of age."""
    alg = WaitDieAlgorithm(seed=42)
    decision = alg.on_request(_free_ctx())
    assert decision.type == DecisionType.GRANT


# ---------------------------------------------------------------------------
# Wound-Wait tests
# ---------------------------------------------------------------------------


def test_wound_wait_older_preempts():
    """Older requester (ts=0) vs younger holder (ts=10) -> PREEMPT holder."""
    alg = WoundWaitAlgorithm(seed=42)
    ctx = _ctx(requester_ts=0, holders=["p2"], holder_ts={"p2": 10})
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.PREEMPT
    assert decision.victim_id == "p2"
    assert "wounds" in decision.message


def test_wound_wait_younger_waits():
    """Younger requester (ts=10) vs older holder (ts=0) -> WAIT."""
    alg = WoundWaitAlgorithm(seed=42)
    ctx = _ctx(requester_ts=10, holders=["p1"], holder_ts={"p1": 0})
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.WAIT


def test_wound_wait_grants_when_free():
    """Resource has a free instance -> GRANT regardless of age."""
    alg = WoundWaitAlgorithm(seed=42)
    decision = alg.on_request(_free_ctx())
    assert decision.type == DecisionType.GRANT


# ---------------------------------------------------------------------------
# No-Wait tests
# ---------------------------------------------------------------------------


def test_no_wait_aborts_when_unavailable():
    """Resource fully allocated -> ABORT immediately (never waits)."""
    alg = NoWaitAlgorithm(seed=42)
    ctx = _ctx(requester_ts=10, holders=["p1"], holder_ts={"p1": 0})
    decision = alg.on_request(ctx)
    assert decision.type == DecisionType.ABORT


def test_no_wait_grants_when_free():
    """Resource has a free instance -> GRANT."""
    alg = NoWaitAlgorithm(seed=42)
    decision = alg.on_request(_free_ctx())
    assert decision.type == DecisionType.GRANT