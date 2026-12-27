"""Pydantic schemas for DeadlockLab API request/response models."""

from datetime import datetime
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field, model_validator
from enum import StrEnum


class AlgorithmName(StrEnum):
    """Supported deadlock prevention algorithms."""

    WAIT_DIE = "wait_die"
    WOUND_WAIT = "wound_wait"
    NO_WAIT = "no_wait"
    CONSERVATIVE_2PL = "conservative_2pl"
    HIERARCHICAL = "hierarchical"
    HAVENDERS = "havenders"
    TIMEOUT_BASED = "timeout_based"
    RANDOMIZED_BACKOFF = "randomized_backoff"
    RESOURCE_PREEMPTION = "resource_preemption"


class EventType(StrEnum):
    """Types of simulation events logged each tick."""

    REQUEST = "REQUEST"
    GRANT = "GRANT"
    WAIT = "WAIT"
    ABORT = "ABORT"
    PREEMPT = "PREEMPT"
    RELEASE = "RELEASE"
    RESTART = "RESTART"
    FINISH = "FINISH"
    DEADLOCK = "DEADLOCK"


class Step(BaseModel):
    """A single step in a process's execution plan.

    The process requests ``resource_id`` and, once granted, holds it
    for ``hold_ticks`` simulation ticks before releasing it.
    """

    resource_id: str = Field(..., description="Resource to request")
    hold_ticks: int = Field(..., ge=1, description="Ticks to hold the resource once granted")


class Resource(BaseModel):
    """A resource in the deadlock simulation."""

    id: str = Field(..., description="Unique resource identifier")
    name: str = Field(..., description="Human-readable resource name")
    instances: int = Field(default=1, ge=1, description="Number of resource instances available")
    order: int = Field(default=0, description="Resource ordering for hierarchical algorithm")


class Process(BaseModel):
    """A process in the deadlock simulation.

    A process arrives at ``arrival_tick``, then executes its ``plan``
    step by step: request -> grant/wait -> hold -> release -> next step.
    ``timestamp`` is the arrival timestamp used by wait-die/wound-wait
    (lower = older process).
    """

    id: str = Field(..., description="Unique process identifier")
    name: str = Field(..., description="Human-readable process name")
    priority: int = Field(default=0, description="Process priority (higher = more privileged)")
    timestamp: int = Field(default=0, description="Arrival timestamp, lower = older")
    arrival_tick: int = Field(default=0, ge=0, description="Tick at which the process arrives")
    plan: List[Step] = Field(default_factory=list, description="Sequence of resource requests")


class SimulationParams(BaseModel):
    """Tunable parameters consumed by the prevention algorithms."""

    # timeout_based
    timeout: int = Field(default=5, ge=0, description="Ticks before timeout-based abort")
    # randomized_backoff
    backoff_min: int = Field(default=1, ge=0, description="Minimum backoff ticks")
    backoff_max: int = Field(default=5, ge=0, description="Maximum backoff ticks")
    # resource_preemption
    priorities: Dict[str, int] = Field(
        default_factory=dict, description="Mapping of process_id -> priority for resource_preemption"
    )
    aging_enabled: bool = Field(default=False, description="Enable aging for resource_preemption")
    aging_threshold: int = Field(default=10, ge=0, description="Ticks before aging starts for resource_preemption")
    # havenders
    havender_request_all: bool = Field(default=False, description="Enable request-all-at-once for havenders")
    havender_release_on_deny: bool = Field(default=False, description="Enable release-on-deny for havenders")
    havender_ascending_order: bool = Field(default=False, description="Enable ascending-order for havenders")


class SimulationConfig(BaseModel):
    """Configuration for a deadlock simulation run."""

    processes: List[Process] = Field(default_factory=list)
    resources: List[Resource] = Field(default_factory=list)
    algorithm: AlgorithmName
    max_ticks: int = Field(default=1000, ge=1, description="Maximum simulation ticks")
    seed: Optional[int] = Field(default=None, description="Random seed for deterministic runs")
    params: SimulationParams = Field(default_factory=SimulationParams)

    @model_validator(mode="after")
    def _validate_workload(self) -> "SimulationConfig":
        _validate_workload(self.processes, self.resources)
        return self


def _validate_workload(processes: List[Process], resources: List[Resource]) -> None:
    """Reject structurally invalid workloads at the API boundary (422).

    The engine indexes processes/resources by id in dicts, so duplicate ids
    would silently collapse entries, and a plan step naming an unknown
    resource would crash the engine with a bare ``KeyError`` (HTTP 500).
    Catching both here turns those into clean client errors. An entirely
    empty workload (no processes/resources) is valid and completes instantly.
    """
    def _duplicates(ids: List[str]) -> List[str]:
        seen: set[str] = set()
        dups: set[str] = set()
        for i in ids:
            if i in seen:
                dups.add(i)
            seen.add(i)
        return sorted(dups)

    dup_processes = _duplicates([p.id for p in processes])
    if dup_processes:
        raise ValueError(f"duplicate process id(s): {', '.join(dup_processes)}")

    dup_resources = _duplicates([r.id for r in resources])
    if dup_resources:
        raise ValueError(f"duplicate resource id(s): {', '.join(dup_resources)}")

    known = {r.id for r in resources}
    unknown = sorted({
        step.resource_id
        for p in processes
        for step in p.plan
        if step.resource_id not in known
    })
    if unknown:
        raise ValueError(
            f"plan step(s) reference unknown resource id(s): {', '.join(unknown)}"
        )


class LogEntry(BaseModel):
    """A single event logged during the simulation."""

    tick: int
    type: EventType
    process_id: str
    resource_id: Optional[str] = None
    message: str


class Snapshot(BaseModel):
    """Resource Allocation Graph snapshot captured at a given tick."""

    tick: int
    nodes: List[Dict[str, Any]]
    request_edges: List[Dict[str, str]]
    hold_edges: List[Dict[str, str]]
    waiting_processes: List[str]
    rag_json: Optional[Dict[str, Any]] = None
    cycle: Optional[List[str]] = None


class ProcessStats(BaseModel):
    """Per-process statistics accumulated over the simulation."""

    process_id: str
    requests_made: int = 0
    grants_received: int = 0
    aborts: int = 0
    preemptions: int = 0
    waits: int = 0
    total_wait_ticks: int = 0
    finished: bool = False
    finish_tick: Optional[int] = None


class SimulationResult(BaseModel):
    """Results from a completed simulation run."""

    simulation_id: str
    algorithm: str
    total_ticks: int
    total_events: int
    total_deadlocks: int
    deadlock_ticks: List[int]
    stopped_reason: str
    logs: List[LogEntry]
    snapshots: List[Snapshot]
    process_stats: Dict[str, ProcessStats]


class RunMetrics(BaseModel):
    """Per-run metrics computed from a SimulationResult."""

    total_aborts: int
    avg_waiting_time: float
    max_waiting_time: int
    throughput: float
    makespan: int
    starvation_count: int
    avg_restarts: float
    total_deadlocks: int
    total_events: int


class AlgorithmParam(BaseModel):
    """A single tunable parameter for an algorithm."""

    name: str
    type: str  # "int", "float", "bool", "str"
    default: Any
    description: str


class AlgorithmInfo(BaseModel):
    """Metadata for a registered deadlock prevention algorithm."""

    name: str
    description: str
    breaks_coffman_condition: str
    parameters: List[AlgorithmParam]


class CompareRequest(BaseModel):
    """Request to compare multiple algorithms on the same workload."""

    processes: List[Process]
    resources: List[Resource]
    algorithms: List[AlgorithmName] = Field(..., min_length=1, max_length=9)
    max_ticks: int = Field(default=1000, ge=1)
    seed: Optional[int] = Field(default=None)
    params: Optional[Dict[str, Any]] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _validate_workload(self) -> "CompareRequest":
        _validate_workload(self.processes, self.resources)
        return self


class CompareEntry(BaseModel):
    """Single algorithm's metrics in a comparison."""

    algorithm: str
    total_aborts: int
    avg_waiting_time: float
    max_waiting_time: int
    throughput: float
    makespan: int
    starvation_count: int
    avg_restarts: float
    total_deadlocks: int
    total_events: int
    stopped_reason: str


class CompareResult(BaseModel):
    """Results of comparing multiple algorithms on the same workload."""

    algorithms: List[CompareEntry]


class Preset(BaseModel):
    """A predefined workload preset."""

    name: str
    description: str
    processes: List[Process]
    resources: List[Resource]
    default_max_ticks: int = 1000
    recommended_algorithm: Optional[AlgorithmName] = None
    recommended_params: Optional[Dict[str, Any]] = None


class HistorySaveRequest(BaseModel):
    """Payload for saving one finished simulation run to history.

    ``metrics`` is optional: when omitted the server recomputes it from
    the supplied result, so clients only strictly need config + result.
    """

    config: SimulationConfig
    result: SimulationResult
    metrics: Optional[RunMetrics] = None


class HistorySummary(BaseModel):
    """Headline view of a saved run (list responses)."""

    id: int
    created_at: datetime
    algorithm: str
    stopped_reason: str
    total_ticks: int
    total_events: int
    total_deadlocks: int
    metrics: Optional[RunMetrics] = None


class HistoryEntry(HistorySummary):
    """Full saved run, including the exact config and result."""

    config: Dict[str, Any]
    result: SimulationResult


class OptimizeParamsRequest(BaseModel):
    """Request to empirically find the best parameters for all 9 algorithms."""

    processes: List[Process] = Field(default_factory=list)
    resources: List[Resource] = Field(default_factory=list)
    max_ticks: int = Field(default=500, ge=1)
    seed: Optional[int] = Field(default=42)

    @model_validator(mode="after")
    def _validate_workload(self) -> "OptimizeParamsRequest":
        _validate_workload(self.processes, self.resources)
        return self


class RecommendedParamEntry(BaseModel):
    """Recommended best parameters and rationale for one algorithm."""

    algorithm: AlgorithmName
    label: str
    category: str
    breaks_coffman: str
    has_tunable_params: bool
    recommended_params: Dict[str, Any]
    score: int
    stopped_reason: str
    metrics: RunMetrics
    baseline_score: int
    baseline_metrics: RunMetrics
    candidates_tested: int
    reason: str
    workload_advice: List[str]


class OptimizeParamsResponse(BaseModel):
    """Best parameters across all 9 algorithms for the active workload."""

    recommendations: List[RecommendedParamEntry]
    best_overall_algorithm: AlgorithmName
    workload_summary: Dict[str, Any]