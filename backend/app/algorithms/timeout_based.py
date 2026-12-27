"""Timeout-based deadlock prevention algorithm.

A process waiting for a resource beyond ``params.timeout`` ticks is
aborted, releases all held resources, and restarts after a delay.

Params:
  timeout (int): Ticks after which a waiting process is aborted (default 5).

Breaks the "hold and wait" Coffman condition via timeouts:
a process cannot wait indefinitely while holding resources.
"""

from typing import Any, Dict, List, Optional

from app.algorithms.base import (
    BaseDeadlockAlgorithm,
    Decision,
    DecisionType,
    AlgorithmContext,
    register_algorithm,
)


@register_algorithm
class TimeoutBasedAlgorithm(BaseDeadlockAlgorithm):
    """Timeout-based prevention implementation."""

    name = "timeout_based"
    description = "Processes abort if they wait too long for a resource."
    breaks_coffman_condition = "Hold and Wait"

    def __init__(
        self,
        seed: Optional[int] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(seed=seed, params=params)
        self._wait_ticks: Dict[str, int] = {}

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide: grant if the resource has a free instance, otherwise WAIT."""
        if ctx.resource_allocated_count < ctx.resource_instances:
            self._wait_ticks.pop(ctx.requesting_process_id, None)
            return Decision(
                type=DecisionType.GRANT,
                message="resource free",
            )
        # Resource busy: return WAIT; wait ticks are incremented in on_tick.
        return Decision(
            type=DecisionType.WAIT,
            message="resource busy, waiting",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        self._wait_ticks.pop(process_id, None)

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Return process_ids that have waited longer than ``timeout`` ticks.

        ``waiting`` maps process_id -> resource_id. We track per-process
        wait ticks internally and abort any that exceed the timeout.
        """
        timeout = self.params.get("timeout", 5)
        to_abort: List[str] = []
        for pid in waiting:
            self._wait_ticks[pid] = self._wait_ticks.get(pid, 0) + 1
            if self._wait_ticks[pid] >= timeout:
                self._wait_ticks.pop(pid, None)
                to_abort.append(pid)
        return to_abort