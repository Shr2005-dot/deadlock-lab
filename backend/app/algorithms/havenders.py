"""HaVenders deadlock prevention algorithm.

A hybrid approach combining three toggleable prevention rules:

  (a) Request all resources at once: on the first request (holding nothing),
      verify every resource in the process's plan is free; if any is busy,
      WAIT holding nothing.
  (b) Release on deny: if a request would be denied/waited, ABORT instead
      so the engine releases all held resources and the process restarts.
  (c) Ascending order: resources have a global number; a process may only
      request a resource whose order is strictly greater than the highest
      order it currently holds; otherwise ABORT with "order violation".

Each rule is toggleable via ``params``:
  havender_request_all, havender_release_on_deny, havender_ascending_order

Breaks: Hold and Wait (rules a, b) and Circular Wait (rule c).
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
class HavendersAlgorithm(BaseDeadlockAlgorithm):
    """HaVenders prevention implementation."""

    name = "havenders"
    description = (
        "Hybrid: request-all-at-once, release-on-deny, and ascending-order "
        "rules, each toggleable via params."
    )
    breaks_coffman_condition = "Hold and Wait / Circular Wait"

    def _busy_planned_resources(self, ctx: AlgorithmContext) -> List[str]:
        """Return planned resources that currently have no free instances."""
        busy: List[str] = []
        for rid in dict.fromkeys(ctx.planned_resources):
            if (
                rid in ctx.all_resource_instances
                and rid in ctx.all_resource_allocated
            ):
                if ctx.all_resource_allocated[rid] >= ctx.all_resource_instances[rid]:
                    busy.append(rid)
            elif rid == ctx.requested_resource_id:
                if ctx.resource_allocated_count >= ctx.resource_instances:
                    busy.append(rid)
        return busy

    def _all_planned_free(self, ctx: AlgorithmContext) -> bool:
        """Return True if every resource in ``ctx.planned_resources`` has a free instance."""
        return len(self._busy_planned_resources(ctx)) == 0

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide using the enabled Havender's rules.

        Rule (c) ascending order is checked first. If violated -> ABORT.
        Rule (a) request-all is checked when holding nothing: if not all
        planned resources are free -> WAIT (or ABORT if rule b).
        Otherwise: grant if free, else WAIT (or ABORT if rule b).
        """
        request_all = self.params.get("havender_request_all", False)
        release_on_deny = self.params.get("havender_release_on_deny", False)
        ascending_order = self.params.get("havender_ascending_order", False)

        # Rule (c): ascending order check
        if ascending_order:
            requested_order = ctx.resource_orders.get(
                ctx.requested_resource_id, 0
            )
            held_orders = [
                ctx.resource_orders.get(rid, 0)
                for rid in ctx.requester_held_resources
            ]
            max_held_order = max(held_orders) if held_orders else -1
            if requested_order <= max_held_order:
                return Decision(
                    type=DecisionType.ABORT,
                    message=(
                        f"order violation: {ctx.requested_resource_id} "
                        f"(order={requested_order}) <= max held order={max_held_order}"
                    ),
                )

        # Rule (a): request all resources at once (when holding nothing)
        if request_all and not ctx.requester_held_resources:
            busy = self._busy_planned_resources(ctx)
            if busy:
                busy_str = ", ".join(busy)
                if release_on_deny:
                    return Decision(
                        type=DecisionType.ABORT,
                        message=f"not all planned resources free ({busy_str} busy); release all and retry",
                    )
                return Decision(
                    type=DecisionType.WAIT,
                    message=f"not all planned resources free ({busy_str} busy); waiting holding nothing",
                )

        # Normal grant / wait decision
        if ctx.resource_allocated_count < ctx.resource_instances:
            return Decision(
                type=DecisionType.GRANT,
                message="resource free",
            )

        # Resource not available
        if release_on_deny:
            return Decision(
                type=DecisionType.ABORT,
                message="resource denied; release all held and retry",
            )
        return Decision(
            type=DecisionType.WAIT,
            message="resource busy",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """HaVenders handles denial via abort; no proactive aborts on tick."""
        return []