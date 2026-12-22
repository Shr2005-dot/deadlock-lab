"""Randomized backoff deadlock prevention algorithm.

On conflict (requested resource not available), the process releases
everything it holds and retries after a random delay in
[backoff_min, backoff_max], computed with a seeded RNG for determinism.

Params:
  backoff_min (int): Minimum backoff ticks (default 1).
  backoff_max (int): Maximum backoff ticks (default 5).

Breaks the "hold and wait" Coffman condition via randomized retries:
instead of all aborted processes retrying at the same time (which
can recreate the same contention), each waits a random interval.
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
class RandomizedBackoffAlgorithm(BaseDeadlockAlgorithm):
    """Randomized backoff prevention implementation."""

    name = "randomized_backoff"
    description = "On conflict, release everything and retry after random delay."
    breaks_coffman_condition = "Hold and Wait"

    def __init__(
        self,
        seed: Optional[int] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(seed=seed, params=params)
        self.backoff_min = self.params.get("backoff_min", 1)
        self.backoff_max = self.params.get("backoff_max", 5)
        self._backoff_until: Dict[str, int] = {}

    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide: grant if free; otherwise ABORT (release all, back off)."""
        if ctx.resource_allocated_count < ctx.resource_instances:
            self._backoff_until.pop(ctx.requesting_process_id, None)
            return Decision(
                type=DecisionType.GRANT,
                message="resource free",
            )
        # Conflict: release everything and back off with random delay.
        return Decision(
            type=DecisionType.ABORT,
            message="resource busy, releasing all and backing off",
        )

    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        pass

    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Randomized backoff does not proactively abort on tick."""
        return []

    def backoff_for(self, process_id: str, tick: int) -> int:
        """Compute a random backoff duration and return the tick at which
        the process may retry. Call this from the engine when a process
        is aborted."""
        backoff = self._rng.randint(self.backoff_min, self.backoff_max)
        retry_tick = tick + backoff
        self._backoff_until[process_id] = retry_tick
        return retry_tick