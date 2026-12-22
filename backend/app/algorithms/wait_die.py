"""Wait-die deadlock prevention algorithm (non-preemptive).

Rule:
  - If the requesting process is OLDER (lower timestamp) than the holder,
    it WAITS for the resource.
  - If the requesting process is YOUNGER (higher timestamp), it ABORTS
    itself ("dies") and restarts later with the SAME timestamp.

Coffman condition broken: Hold and Wait.
A younger process is never allowed to wait while holding resources; it
aborts instead, eliminating the possibility of a circular wait chain
where younger processes hold resources older ones need.
"""

from typing import Dict, List

from app.algorithms.base import (
    BaseDeadlockAlgorithm,
    Decision,
    DecisionType,
    AlgorithmContext,
    register_algorithm,
)


@register_algorithm
class WaitDieAlgorithm(BaseDeadlockAlgorithm):
    """Wait-die prevention implementation."""

    name = "wait_die"
    description = "Older processes wait; younger processes abort (die) instead of waiting."
    breaks_coffman_condition = "Hold and Wait"

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide based on process age (timestamp).

        If the resource has a free instance, grant it.
        Otherwise compare the requester's timestamp with each holder's:
        older requester waits; younger requester aborts.
        """
        # Resource is available
        if ctx.resource_allocated_count < ctx.resource_instances:
            return Decision(
                type=DecisionType.GRANT,
                message="resource has free instance",
            )

        requester_ts = ctx.requester_timestamp

        # Resource fully allocated; compare ages against all holders
        for holder_id in ctx.current_holders:
            holder_ts = ctx.holder_timestamps.get(holder_id, 0)
            if requester_ts < holder_ts:
                # Requester is older -> wait for the holder
                return Decision(
                    type=DecisionType.WAIT,
                    message=f"older than holder {holder_id}",
                )
            # Requester is younger or same age -> die (abort)

        return Decision(
            type=DecisionType.ABORT,
            message="younger than holder, dies",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Wait-die is non-preemptive; no proactive aborts on tick."""
        return []