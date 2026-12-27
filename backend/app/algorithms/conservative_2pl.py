"""Conservative Two-Phase Locking deadlock prevention.

Rule:
  - A process must acquire ALL resources of its plan up front, atomically.
  - On the first request (holding nothing), the algorithm checks whether
    every resource in the process's plan is currently free. If any is busy,
    the process WAITS holding nothing.
  - Once the first resource is granted, subsequent requests in the same
    plan are granted immediately (the set was already verified).

Coffman condition broken: Hold and Wait.
A process never holds one resource while waiting for another; it either
holds everything it needs or nothing at all.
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
class Conservative2PLAlgorithm(BaseDeadlockAlgorithm):
    """Conservative 2PL prevention implementation."""

    name = "conservative_2pl"
    description = "Acquire all locks upfront in one atomic phase; release only after completion."
    breaks_coffman_condition = "Hold and Wait"

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide: grant only if all required locks can be acquired atomically.

        When the process holds nothing (first request or restart), verify
        that every resource in ``planned_resources`` is currently free.
        If any is busy, WAIT holding nothing. Otherwise GRANT.
        Once the process already holds resources, subsequent requests are
        granted because the full set was already verified.
        """
        # Resource has a free instance for the current request
        if ctx.resource_allocated_count < ctx.resource_instances:
            # If we already hold resources, this is a subsequent request
            # in the same acquisition phase; grant it.
            if ctx.requester_held_resources:
                return Decision(
                    type=DecisionType.GRANT,
                    message="subsequent request in acquired set",
                )
            # First request: check that ALL planned resources are free
            busy = [
                rid
                for rid in dict.fromkeys(ctx.planned_resources)
                if not self._resource_is_free(rid, ctx)
            ]
            if not busy:
                return Decision(
                    type=DecisionType.GRANT,
                    message="all planned resources free; acquiring full set atomically",
                )
            return Decision(
                type=DecisionType.WAIT,
                message=f"planned resource(s) busy ({', '.join(busy)}); waiting holding nothing",
            )

        # Current resource not available
        if not ctx.requester_held_resources:
            return Decision(
                type=DecisionType.WAIT,
                message="resource busy, waiting holding nothing",
            )
        # We already hold resources from this atomic set; grant subsequent
        return Decision(
            type=DecisionType.GRANT,
            message="subsequent request in acquired set",
        )

    def _resource_is_free(self, resource_id: str, ctx: AlgorithmContext) -> bool:
        """Return True if ``resource_id`` has at least one free instance."""
        if (
            resource_id in ctx.all_resource_instances
            and resource_id in ctx.all_resource_allocated
        ):
            return (
                ctx.all_resource_allocated[resource_id]
                < ctx.all_resource_instances[resource_id]
            )
        if resource_id == ctx.requested_resource_id:
            return ctx.resource_allocated_count < ctx.resource_instances
        return True

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Conservative 2PL handles waiting on request; no proactive aborts."""
        return []