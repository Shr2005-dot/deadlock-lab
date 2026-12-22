"""Hierarchical Locking deadlock prevention algorithm.

Rule:
  - Resources have a global ``order`` number.
  - A process may only request a resource whose order is strictly greater
    than the highest order of any resource it currently holds.
  - Requesting a resource with order <= the highest held order is an
    ``order violation`` -> ABORT.

Coffman condition broken: Circular Wait.
By forcing all processes to acquire resources in a single global order,
circular wait chains (P1 waits for R held by P2, P2 waits for R held by P1)
can never form.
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
class HierarchicalAlgorithm(BaseDeadlockAlgorithm):
    """Hierarchical ordering prevention implementation."""

    name = "hierarchical"
    description = "Resources must be requested in a fixed global order."
    breaks_coffman_condition = "Circular Wait"

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide: grant only if the requested resource's order is greater
        than the highest order of any resource the process currently holds;
        otherwise ABORT with "order violation".

        If the order check passes but the resource is unavailable, WAIT.
        """
        requested_order = ctx.resource_orders.get(ctx.requested_resource_id, 0)

        # Compute the highest order among resources currently held by the
        # requesting process.
        held_orders = [
            ctx.resource_orders.get(rid, 0)
            for rid in ctx.requester_held_resources
        ]
        max_held_order = max(held_orders) if held_orders else -1

        # Order violation: cannot request a resource with order <= max held
        if requested_order <= max_held_order:
            return Decision(
                type=DecisionType.ABORT,
                message=f"order violation: requested {ctx.requested_resource_id} "
                f"(order={requested_order}) <= max held order={max_held_order}",
            )

        # Order respected: grant if free, otherwise wait
        if ctx.resource_allocated_count < ctx.resource_instances:
            return Decision(
                type=DecisionType.GRANT,
                message="order respected, resource free",
            )
        return Decision(
            type=DecisionType.WAIT,
            message="order respected, resource busy",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Hierarchical locking handles ordering on request; no proactive aborts."""
        return []