"""DeadlockLab deadlock prevention algorithms package.

Import all algorithm modules to register them in ALGORITHM_REGISTRY.
"""

from app.algorithms import (
    wait_die,
    wound_wait,
    no_wait,
    conservative_2pl,
    hierarchical,
    havenders,
    timeout_based,
    randomized_backoff,
    resource_preemption,
)

__all__ = [
    "wait_die",
    "wound_wait",
    "no_wait",
    "conservative_2pl",
    "hierarchical",
    "havenders",
    "timeout_based",
    "randomized_backoff",
    "resource_preemption",
]