"""No-wait deadlock prevention algorithm.

Rule:
  - If the requested resource has a free instance, GRANT it.
  - If the resource is not available, ABORT immediately — the process
    never waits while holding (or seeking) resources.

Coffman condition broken: Hold and Wait.
A process never holds one resource while waiting for another; if it
cannot get what it needs right away, it aborts and restarts later.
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
class NoWaitAlgorithm(BaseDeadlockAlgorithm):
    """No-wait prevention implementation."""

    name = "no_wait"
    description = "If resource is not available, abort immediately; never waits."
    breaks_coffman_condition = "Hold and Wait"

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide: grant only if the resource has a free instance;
        otherwise abort immediately (never wait)."""
        if ctx.resource_allocated_count < ctx.resource_instances:
            return Decision(
                type=DecisionType.GRANT,
                message="resource has free instance",
            )
        return Decision(
            type=DecisionType.ABORT,
            message="resource not available, aborts immediately",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """No-wait never has waiting processes; nothing to do on tick."""
        return []