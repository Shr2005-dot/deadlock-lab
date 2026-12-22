"""Wound-wait deadlock prevention algorithm (preemptive).

Rule:
  - If the requesting process is OLDER (lower timestamp) than the holder,
    it PREEMPTS ("wounds") the holder — the holder is aborted and the
    requester gets the resource.
  - If the requesting process is YOUNGER (higher timestamp), it WAITS.

Coffman condition broken: Hold and Wait.
Older processes never wait for younger ones; they preempt instead,
preventing circular wait chains where an older process blocks behind
a younger one.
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
class WoundWaitAlgorithm(BaseDeadlockAlgorithm):
    """Wound-wait prevention implementation."""

    name = "wound_wait"
    description = "Older processes wound (preempt) younger ones; younger processes wait."
    breaks_coffman_condition = "Hold and Wait"

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide based on process age (timestamp).

        If the resource has a free instance, grant it.
        Otherwise compare the requester's timestamp with each holder's:
        older requester preempts (wounds) the holder; younger requester waits.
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
                # Requester is older -> wound (preempt) the holder
                return Decision(
                    type=DecisionType.PREEMPT,
                    victim_id=holder_id,
                    message=f"older than holder {holder_id}, wounds",
                )
            # Requester is younger or same age -> wait

        return Decision(
            type=DecisionType.WAIT,
            message="younger than holder, waits",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Wound-wait handles preemption on request; no proactive aborts on tick."""
        return []