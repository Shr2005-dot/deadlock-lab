"""Abstract base class for deadlock prevention algorithms.

Every prevention algorithm extends BaseDeadlockAlgorithm and implements
on_request, on_release, and on_tick. The engine calls these hooks each
tick and applies the returned Decision.
"""

from abc import ABC, abstractmethod
from typing import Optional, List, Dict, Any
import random

from pydantic import BaseModel, Field
from enum import Enum

from app.models import AlgorithmName


class DecisionType(str, Enum):
    """Possible decisions returned by an algorithm for a resource request."""

    GRANT = "GRANT"
    WAIT = "WAIT"
    ABORT = "ABORT"
    PREEMPT = "PREEMPT"


class Decision(BaseModel):
    """Decision returned by BaseDeadlockAlgorithm.on_request."""

    type: DecisionType
    victim_id: Optional[str] = Field(
        default=None, description="Victim process id for PREEMPT decisions"
    )
    message: str = Field(default="")


class AlgorithmContext(BaseModel):
    """Context passed to BaseDeadlockAlgorithm.on_request."""

    tick: int
    requesting_process_id: str
    requested_resource_id: str
    requester_timestamp: int
    requester_priority: int
    current_holders: List[str]
    requester_held_resources: List[str]
    resource_instances: int
    resource_allocated_count: int
    holder_timestamps: Dict[str, int] = Field(
        default_factory=dict,
        description="Mapping of holder process_id to its timestamp",
    )
    holder_priorities: Dict[str, int] = Field(
        default_factory=dict,
        description="Mapping of holder process_id to its priority",
    )
    planned_resources: List[str] = Field(
        default_factory=list,
        description="All resources in the process's plan (for atomic acquisition)",
    )
    resource_orders: Dict[str, int] = Field(
        default_factory=dict,
        description="Mapping of resource_id to its global ordering number",
    )
    all_resource_instances: Dict[str, int] = Field(
        default_factory=dict,
        description="Mapping of every resource_id to its total instance count",
    )
    all_resource_allocated: Dict[str, int] = Field(
        default_factory=dict,
        description="Mapping of every resource_id to its currently allocated instance count",
    )


# Algorithm registry: name -> class
ALGORITHM_REGISTRY: Dict[str, type] = {}


def register_algorithm(cls: type) -> type:
    """Register an algorithm class in ALGORITHM_REGISTRY by its .name attribute."""
    ALGORITHM_REGISTRY[cls.name] = cls
    return cls


class BaseDeadlockAlgorithm(ABC):
    """Abstract base for deadlock prevention algorithms."""

    name: str = "base"
    description: str = "Base deadlock prevention algorithm"
    breaks_coffman_condition: str = "None"

    def __init__(
        self,
        seed: Optional[int] = None,
        params: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.seed = seed
        self.params = params or {}
        self._rng = random.Random(seed)

    @abstractmethod
    def on_request(self, ctx: AlgorithmContext) -> Decision:
        """Decide how to handle a resource request."""
        raise NotImplementedError("on_request() not implemented")

    @abstractmethod
    def on_release(self, process_id: str, resource_id: str, tick: int) -> None:
        """Called when a process releases a resource."""
        raise NotImplementedError("on_release() not implemented")

    @abstractmethod
    def on_tick(self, tick: int, waiting: Dict[str, str]) -> List[str]:
        """Called every tick. Returns process_ids to abort."""
        raise NotImplementedError("on_tick() not implemented")