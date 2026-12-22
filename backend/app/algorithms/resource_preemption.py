"""Resource preemption deadlock prevention algorithm.

A higher-priority requester can forcibly take a resource from a
lower-priority holder (the victim rolls back and restarts). A
lower-priority requester waits. Optional aging prevents starvation by
gradually raising the effective priority of waiting processes.

Params:
  priorities (dict[str, int]): Mapping of process_id -> priority
    (higher = more privileged). Defaults to 0 for unknown processes.
  aging_enabled (bool): If True, waiting processes gain +1 effective
    priority per tick waited (default False).
  aging_threshold (int): Ticks of waiting before aging starts applying
    (default 10).

Breaks the "no preemption" Coffman condition:
a resource can be taken from a process rather than waiting for release.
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
class ResourcePreemptionAlgorithm(BaseDeadlockAlgorithm):
    """Resource preemption prevention implementation."""

    name = "resource_preemption"
    description = ("Higher-priority requester preempts lower-priority holder; "
                   "aging optional for starvation protection.")
    breaks_coffman_condition = "No Preemption"

    def __init__(
        self,
        seed: Optional[int] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(seed=seed, params=params)
        self.priorities: Dict[str, int] = self.params.get("priorities", {})
        self.aging_enabled = self.params.get("aging_enabled", False)
        self.aging_threshold = self.params.get("aging_threshold", 10)
        # Track how many ticks each process has been waiting
        self._wait_ticks: Dict[str, int] = {}

    def _effective_priority(self, process_id: str) -> int:
        """Return effective priority including aging bonus."""
        base = self.priorities.get(process_id, 0)
        if not self.aging_enabled:
            return base
        wait = self._wait_ticks.get(process_id, 0)
        if wait >= self.aging_threshold:
            return base + (wait - self.aging_threshold + 1)
        return base

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide: grant if free; preempt lower-priority holder;
        otherwise WAIT."""
        if ctx.resource_allocated_count < ctx.resource_instances:
            self._wait_ticks.pop(ctx.requesting_process_id, None)
            return Decision(
                type=DecisionType.GRANT,
                message="resource free",
            )

        requester_priority = self._effective_priority(ctx.requesting_process_id)

        # Find a holder with lower effective priority to preempt
        for holder_id in ctx.current_holders:
            holder_priority = self._effective_priority(holder_id)
            if requester_priority > holder_priority:
                return Decision(
                    type=DecisionType.PREEMPT,
                    victim_id=holder_id,
                    message=(
                        f"requester {ctx.requesting_process_id} "
                        f"(eff.prio={requester_priority}) preempts "
                        f"holder {holder_id} (eff.prio={holder_priority})"
                    ),
                )

        # No lower-priority holder: track wait and return WAIT
        self._wait_ticks[ctx.requesting_process_id] = (
            self._wait_ticks.get(ctx.requesting_process_id, 0) + 1
        )
        return Decision(
            type=DecisionType.WAIT,
            message="resource held by equal/higher priority, waiting",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        self._wait_ticks.pop(process_id, None)

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Increment wait ticks for waiting processes (supports aging).

        Does not proactively abort; preemption happens on request.
        """
        for pid in waiting:
            self._wait_ticks[pid] = self._wait_ticks.get(pid, 0) + 1
        return []