"""FastAPI router for simulation endpoints."""

from fastapi import APIRouter

from app.algorithms.base import ALGORITHM_REGISTRY
from app.engine import SimulationEngine
from app.metrics import compute_metrics
from app.models import (
    AlgorithmInfo,
    AlgorithmName,
    AlgorithmParam,
    CompareEntry,
    CompareRequest,
    CompareResult,
    LogEntry,
    OptimizeParamsRequest,
    OptimizeParamsResponse,
    Preset,
    Process,
    RecommendedParamEntry,
    Resource,
    RunMetrics,
    SimulationConfig,
    SimulationParams,
    SimulationResult,
    Step,
)

router = APIRouter()


# Map algorithm names to their relevant SimulationParams fields
ALGORITHM_PARAM_MAP: dict[str, list[str]] = {
    "wait_die": [],
    "wound_wait": [],
    "no_wait": [],
    "conservative_2pl": [],
    "hierarchical": [],
    "havenders": [
        "havender_request_all",
        "havender_release_on_deny",
        "havender_ascending_order",
    ],
    "timeout_based": ["timeout"],
    "randomized_backoff": ["backoff_min", "backoff_max"],
    "resource_preemption": [
        "priorities",
        "aging_enabled",
        "aging_threshold",
    ],
}


def _algorithm_param_schema(cls) -> list[AlgorithmParam]:
    """Build a parameter schema from SimulationParams for the given algorithm."""
    import inspect
    from pydantic_core import PydanticUndefined

    algo_name = cls.name
    param_names = ALGORITHM_PARAM_MAP.get(algo_name, [])

    params = []
    for pname in param_names:
        # Get the field from SimulationParams model
        field = SimulationParams.model_fields.get(pname)
        if field is None:
            continue
        ptype = "str"
        if field.annotation is int:
            ptype = "int"
        elif field.annotation is float:
            ptype = "float"
        elif field.annotation is bool:
            ptype = "bool"
        default = field.default
        if default is PydanticUndefined:
            default = None
        params.append(
            AlgorithmParam(
                name=pname,
                type=ptype,
                default=default,
                description=field.description or "",
            )
        )
    return params


@router.post("/run", response_model=SimulationResult)
async def run_simulation(config: SimulationConfig) -> SimulationResult:
    """Run a deadlock prevention simulation with the given configuration.

    Creates a :class:`SimulationEngine`, runs it to completion
    (or until deadlock / livelock / max_ticks), and returns the
    :class:`SimulationResult`.
    """
    engine = SimulationEngine(config)
    return engine.run()


@router.post("/simulate", response_model=dict)
async def simulate(config: SimulationConfig) -> dict:
    """Run a simulation and return logs, snapshots, and computed metrics.

    The response includes:
    * ``result`` — full :class:`SimulationResult`
    * ``metrics`` — :class:`RunMetrics` computed from the result
    """
    engine = SimulationEngine(config)
    result = engine.run()
    metrics = compute_metrics(result)
    return {"result": result, "metrics": metrics}


@router.get("/algorithms", response_model=list[AlgorithmInfo])
async def list_algorithms() -> list[AlgorithmInfo]:
    """Return metadata for all registered deadlock prevention algorithms."""
    result = []
    for name, cls in sorted(ALGORITHM_REGISTRY.items()):
        result.append(
            AlgorithmInfo(
                name=cls.name,
                description=cls.description,
                breaks_coffman_condition=cls.breaks_coffman_condition,
                parameters=_algorithm_param_schema(cls),
            )
        )
    return result


@router.post("/compare", response_model=CompareResult)
async def compare_algorithms(request: CompareRequest) -> CompareResult:
    """Run the same workload on multiple algorithms and compare metrics."""
    entries: list[CompareEntry] = []
    for algo_name in request.algorithms:
        config = SimulationConfig(
            processes=request.processes,
            resources=request.resources,
            algorithm=algo_name,
            max_ticks=request.max_ticks,
            seed=request.seed,
            params=request.params,
        )
        engine = SimulationEngine(config)
        result = engine.run()
        m = compute_metrics(result)
        entries.append(
            CompareEntry(
                algorithm=result.algorithm,
                total_aborts=m["total_aborts"],
                avg_waiting_time=m["avg_waiting_time"],
                max_waiting_time=m["max_waiting_time"],
                throughput=m["throughput"],
                makespan=m["makespan"],
                starvation_count=m["starvation_count"],
                avg_restarts=m["avg_restarts"],
                total_deadlocks=m["total_deadlocks"],
                total_events=m["total_events"],
                stopped_reason=result.stopped_reason,
            )
        )
    return CompareResult(algorithms=entries)


@router.get("/presets", response_model=list[Preset])
async def list_presets() -> list[Preset]:
    """Return predefined workload presets for common deadlock scenarios."""
    return _presets


@router.post("/reset")
async def reset_simulation() -> dict[str, str]:
    """Reset the simulation state."""
    return {"status": "reset"}


# ---------------------------------------------------------------------------
# Parameter optimizer (runs real simulations across candidate parameter sets)
# ---------------------------------------------------------------------------

_ALGO_META: dict[AlgorithmName, tuple[str, str, str]] = {
    AlgorithmName.WAIT_DIE: ("Wait-Die", "Timestamp (Non-preemptive)", "Hold and Wait"),
    AlgorithmName.WOUND_WAIT: ("Wound-Wait", "Timestamp (Preemptive)", "Hold and Wait"),
    AlgorithmName.NO_WAIT: ("No-Wait", "Immediate Abort", "Hold and Wait"),
    AlgorithmName.CONSERVATIVE_2PL: ("Conservative 2PL", "Atomic Pre-locking", "Hold and Wait"),
    AlgorithmName.HIERARCHICAL: ("Hierarchical", "Global Lock Ordering", "Circular Wait"),
    AlgorithmName.HAVENDERS: ("HaVenders", "Hybrid Rule Policy", "Hold and Wait / Circular Wait"),
    AlgorithmName.TIMEOUT_BASED: ("Timeout-Based", "Bounded Wait Timer", "Hold and Wait"),
    AlgorithmName.RANDOMIZED_BACKOFF: ("Randomized Backoff", "Stochastic Retry Delay", "Hold and Wait"),
    AlgorithmName.RESOURCE_PREEMPTION: ("Resource Preemption", "Priority + Aging", "No Preemption"),
}


def _score_run(metrics: dict, stopped_reason: str) -> int:
    """Absolute 0-100 efficiency score so candidate params can be ranked consistently."""
    score = 0.0
    # Completion / deadlock safety (35 pts)
    if stopped_reason == "completed":
        score += 35.0
    elif stopped_reason == "max_ticks":
        score += 10.0
    if metrics["total_deadlocks"] == 0:
        score += 15.0
    # Throughput (up to 20 pts, saturating nicely at 0.5 proc/tick)
    score += min(20.0, metrics["throughput"] * 40.0)
    # Aborts penalty (up to 15 pts)
    score += max(0.0, 15.0 - metrics["total_aborts"] * 1.2)
    # Average wait penalty (up to 10 pts)
    score += max(0.0, 10.0 - metrics["avg_waiting_time"] * 0.6)
    # Starvation penalty (up to 5 pts)
    score += max(0.0, 5.0 - metrics["starvation_count"] * 2.5)
    return max(0, min(100, round(score)))


def _eval_candidate(
    request: OptimizeParamsRequest,
    algo: AlgorithmName,
    params: dict,
) -> tuple[int, dict, str]:
    config = SimulationConfig(
        processes=request.processes,
        resources=request.resources,
        algorithm=algo,
        max_ticks=request.max_ticks,
        seed=request.seed,
        params=SimulationParams(**params),
    )
    result = SimulationEngine(config).run()
    metrics = compute_metrics(result)
    return _score_run(metrics, result.stopped_reason), metrics, result.stopped_reason


@router.post("/optimize-params", response_model=OptimizeParamsResponse)
async def optimize_parameters(request: OptimizeParamsRequest) -> OptimizeParamsResponse:
    """Test candidate parameters for all 9 algorithms on the given workload."""
    hold_values = [
        step.hold_ticks for p in request.processes for step in p.plan
    ] or [1]
    avg_hold = round(sum(hold_values) / len(hold_values), 2)
    max_hold = max(hold_values)

    order_map = {r.id: r.order for r in request.resources}
    has_order_violation = False
    for p in request.processes:
        orders = [order_map.get(s.resource_id, 0) for s in p.plan]
        if any(orders[i] >= orders[i + 1] for i in range(len(orders) - 1)):
            has_order_violation = True
            break

    priorities = [p.priority for p in request.processes]
    has_priority_spread = len(set(priorities)) > 1
    default_priorities = {p.id: p.priority for p in request.processes}

    # Build workload-aware candidates for the 4 tunable algorithms
    timeout_candidates = sorted(
        {1, 2, 3, max(2, int(round(avg_hold))), max(3, max_hold), max(5, max_hold + 2), max(8, max_hold * 2), 15}
    )
    backoff_candidates = [
        (1, 2),
        (1, 3),
        (1, 5),
        (2, 5),
        (2, max(4, max_hold + 1)),
        (3, max(6, max_hold * 2)),
    ]
    havender_candidates = [
        {
            "havender_request_all": req_all,
            "havender_release_on_deny": rel,
            "havender_ascending_order": asc,
        }
        for req_all in (False, True)
        for rel in (False, True)
        for asc in (False, True)
    ]
    aging_candidates = [
        {"priorities": default_priorities, "aging_enabled": False, "aging_threshold": 10},
        {"priorities": default_priorities, "aging_enabled": True, "aging_threshold": 1},
        {"priorities": default_priorities, "aging_enabled": True, "aging_threshold": 3},
        {"priorities": default_priorities, "aging_enabled": True, "aging_threshold": 5},
        {"priorities": default_priorities, "aging_enabled": True, "aging_threshold": max(6, max_hold)},
        {"priorities": default_priorities, "aging_enabled": True, "aging_threshold": 12},
    ]

    recommendations: list[RecommendedParamEntry] = []

    ordered_algos = [
        AlgorithmName.WAIT_DIE,
        AlgorithmName.WOUND_WAIT,
        AlgorithmName.NO_WAIT,
        AlgorithmName.CONSERVATIVE_2PL,
        AlgorithmName.HIERARCHICAL,
        AlgorithmName.HAVENDERS,
        AlgorithmName.TIMEOUT_BASED,
        AlgorithmName.RANDOMIZED_BACKOFF,
        AlgorithmName.RESOURCE_PREEMPTION,
    ]

    for algo in ordered_algos:
        label, category, breaks = _ALGO_META[algo]
        baseline_params: dict = {}
        if algo == AlgorithmName.TIMEOUT_BASED:
            baseline_params = {"timeout": 5}
            candidates = [{"timeout": t} for t in timeout_candidates]
            has_tunable = True
        elif algo == AlgorithmName.RANDOMIZED_BACKOFF:
            baseline_params = {"backoff_min": 1, "backoff_max": 5}
            candidates = [{"backoff_min": lo, "backoff_max": hi} for lo, hi in backoff_candidates]
            has_tunable = True
        elif algo == AlgorithmName.HAVENDERS:
            baseline_params = {
                "havender_request_all": False,
                "havender_release_on_deny": False,
                "havender_ascending_order": False,
            }
            candidates = havender_candidates
            has_tunable = True
        elif algo == AlgorithmName.RESOURCE_PREEMPTION:
            baseline_params = {
                "priorities": default_priorities,
                "aging_enabled": False,
                "aging_threshold": 10,
            }
            candidates = aging_candidates
            has_tunable = True
        else:
            candidates = [{}]
            has_tunable = False

        base_score, base_metrics, _ = _eval_candidate(request, algo, baseline_params)

        best_params = baseline_params
        best_score = base_score
        best_metrics = base_metrics
        best_stopped = "completed"

        for idx, cand in enumerate(candidates):
            score, metrics, stopped = _eval_candidate(request, algo, cand)
            is_better = (
                idx == 0
                or score > best_score
                or (
                    score == best_score
                    and (
                        metrics["total_aborts"] < best_metrics["total_aborts"]
                        or (
                            metrics["total_aborts"] == best_metrics["total_aborts"]
                            and metrics["avg_waiting_time"] < best_metrics["avg_waiting_time"]
                        )
                    )
                )
            )
            if is_better:
                best_params = cand
                best_score = score
                best_metrics = metrics
                best_stopped = stopped

        advice: list[str] = []
        if algo in (AlgorithmName.WAIT_DIE, AlgorithmName.WOUND_WAIT):
            ts_list = [f"{p.id}={p.timestamp}" for p in sorted(request.processes, key=lambda x: x.timestamp)]
            advice.append(f"Uses process timestamps (lower = older): {', '.join(ts_list[:6]) or 'none'}.")
            if len({p.timestamp for p in request.processes}) < len(request.processes):
                advice.append("Give each process a unique timestamp so conflict tie-breaking stays predictable.")
            else:
                advice.append("Unique timestamps ensure strict oldest-first conflict resolution.")
            reason = (
                f"No runtime knobs needed — driven by process timestamps. "
                f"Finished {best_stopped} with {best_metrics['total_aborts']} aborts and {best_metrics['avg_waiting_time']:.1f}t avg wait."
            )
        elif algo == AlgorithmName.NO_WAIT:
            advice.append("No runtime knobs — aborts immediately whenever a requested resource is busy.")
            advice.append(f"Best suited when hold times are short (current max hold: {max_hold}t).")
            reason = (
                f"Zero-wait policy produced {best_metrics['total_aborts']} aborts "
                f"and {best_metrics['throughput']:.3f} proc/t throughput."
            )
        elif algo == AlgorithmName.CONSERVATIVE_2PL:
            advice.append("No runtime knobs — acquires all planned resources atomically before running.")
            advice.append("Works best when every process's full resource plan is known upfront.")
            reason = (
                f"Atomic pre-locking completed with {best_metrics['total_aborts']} aborts "
                f"and {best_metrics['avg_waiting_time']:.1f}t avg wait."
            )
        elif algo == AlgorithmName.HIERARCHICAL:
            ord_list = [f"{r.id}#{r.order}" for r in sorted(request.resources, key=lambda x: x.order)]
            advice.append(f"Driven by resource order values: {', '.join(ord_list[:6]) or 'none'}.")
            if has_order_violation:
                advice.append("Some plans request resources out of ascending order — reorder plan steps to match resource orders.")
            else:
                advice.append("All current process plans follow strictly ascending resource order.")
            reason = (
                f"Lock ordering yielded {best_metrics['total_aborts']} aborts "
                f"and {best_metrics['total_deadlocks']} deadlocks."
            )
        elif algo == AlgorithmName.TIMEOUT_BASED:
            t_val = best_params["timeout"]
            advice.append(f"Workload hold times average {avg_hold}t (max {max_hold}t).")
            advice.append(f"Timeout = {t_val}t balances breaking cycles quickly without unnecessary aborts.")
            reason = (
                f"Tested {len(candidates)} timeout values. Timeout={t_val}t scored {best_score}/100 "
                f"({best_metrics['total_aborts']} aborts, {best_metrics['avg_waiting_time']:.1f}t avg wait)."
            )
        elif algo == AlgorithmName.RANDOMIZED_BACKOFF:
            lo, hi = best_params["backoff_min"], best_params["backoff_max"]
            advice.append(f"Random delay window [{lo}, {hi}]t spreads out retries after contention.")
            advice.append("Set a fixed Seed in the Simulator to reproduce the exact same retry order.")
            reason = (
                f"Tested {len(candidates)} backoff windows. [{lo}, {hi}]t scored {best_score}/100 "
                f"({best_metrics['total_aborts']} aborts, {best_metrics['throughput']:.3f} proc/t)."
            )
        elif algo == AlgorithmName.HAVENDERS:
            enabled = [
                name
                for key, name in [
                    ("havender_request_all", "Request All"),
                    ("havender_release_on_deny", "Release on Deny"),
                    ("havender_ascending_order", "Ascending Order"),
                ]
                if best_params.get(key)
            ]
            rule_text = ", ".join(enabled) if enabled else "All rules off (default grant/wait)"
            advice.append(f"Best rule combination: {rule_text}.")
            if has_order_violation and best_params.get("havender_ascending_order"):
                advice.append("Ascending Order is active — ensure plans request higher-order resources later.")
            reason = (
                f"Tested all 8 rule combinations. Best scored {best_score}/100 "
                f"({best_metrics['total_aborts']} aborts, {best_metrics['total_deadlocks']} deadlocks)."
            )
        else:  # RESOURCE_PREEMPTION
            if best_params.get("aging_enabled"):
                advice.append(
                    f"Enable aging at threshold {best_params['aging_threshold']}t to prevent low-priority starvation."
                )
            else:
                advice.append("Aging not needed on this workload — no starvation occurred without it.")
            if has_priority_spread:
                advice.append("Distinct process priorities detected — higher values preempt lower ones.")
            else:
                advice.append("All processes share the same priority — assign distinct values for true preemption.")
            reason = (
                f"Tested {len(candidates)} aging configs. Scored {best_score}/100 "
                f"({best_metrics['starvation_count']} starved, {best_metrics['total_aborts']} aborts)."
            )

        recommendations.append(
            RecommendedParamEntry(
                algorithm=algo,
                label=label,
                category=category,
                breaks_coffman=breaks,
                has_tunable_params=has_tunable,
                recommended_params=best_params,
                score=best_score,
                stopped_reason=best_stopped,
                metrics=RunMetrics(**best_metrics),
                baseline_score=base_score,
                baseline_metrics=RunMetrics(**base_metrics),
                candidates_tested=len(candidates),
                reason=reason,
                workload_advice=advice,
            )
        )

    best_overall = max(
        recommendations,
        key=lambda r: (r.score, -r.metrics.total_aborts, r.metrics.throughput),
    ).algorithm

    return OptimizeParamsResponse(
        recommendations=recommendations,
        best_overall_algorithm=best_overall,
        workload_summary={
            "process_count": len(request.processes),
            "resource_count": len(request.resources),
            "avg_hold_ticks": avg_hold,
            "max_hold_ticks": max_hold,
            "has_order_violation": has_order_violation,
            "has_priority_spread": has_priority_spread,
        },
    )


# ---------------------------------------------------------------------------
# Preset workloads
# ---------------------------------------------------------------------------

_presets: list[Preset] = [
    Preset(
        name="print_spooler_deadlock",
        description="OS print spooler deadlock: concurrent print daemon jobs lock printers and spooler buffers in a circular wait.",
        processes=[
            Process(
                id="cupsd_1",
                name="CUPS Job 1 (PDF)",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="lp_0", hold_ticks=5), Step(resource_id="spool_a", hold_ticks=5)],
            ),
            Process(
                id="cupsd_2",
                name="CUPS Job 2 (PS)",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="spool_a", hold_ticks=5), Step(resource_id="lp_1", hold_ticks=5)],
            ),
            Process(
                id="cupsd_3",
                name="CUPS Job 3 (PCL)",
                priority=0,
                timestamp=3,
                arrival_tick=0,
                plan=[Step(resource_id="lp_1", hold_ticks=5), Step(resource_id="spool_b", hold_ticks=5)],
            ),
            Process(
                id="cupsd_4",
                name="CUPS Job 4 (RAW)",
                priority=0,
                timestamp=4,
                arrival_tick=0,
                plan=[Step(resource_id="spool_b", hold_ticks=5), Step(resource_id="lp_0", hold_ticks=5)],
            ),
        ],
        resources=[
            Resource(id="lp_0", name="Laser Printer (lp0)", instances=1, order=1),
            Resource(id="spool_a", name="Spool Buffer A", instances=1, order=2),
            Resource(id="lp_1", name="Duplex Printer (lp1)", instances=1, order=3),
            Resource(id="spool_b", name="Spool Buffer B", instances=1, order=4),
        ],
        default_max_ticks=500,
    ),
    Preset(
        name="vfs_inode_journal_deadlock",
        description="Five OS kernel threads renaming and flushing files while acquiring VFS inode, dentry, and journal locks in a ring.",
        processes=[
            Process(
                id="kworker_1",
                name="kworker/rename-1",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="inode_var", hold_ticks=3), Step(resource_id="dcache", hold_ticks=3)],
            ),
            Process(
                id="kworker_2",
                name="kworker/rename-2",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="dcache", hold_ticks=3), Step(resource_id="inode_tmp", hold_ticks=3)],
            ),
            Process(
                id="kworker_3",
                name="kworker/fsync-3",
                priority=0,
                timestamp=3,
                arrival_tick=0,
                plan=[Step(resource_id="inode_tmp", hold_ticks=3), Step(resource_id="jbd2_log", hold_ticks=3)],
            ),
            Process(
                id="kworker_4",
                name="kworker/flush-4",
                priority=0,
                timestamp=4,
                arrival_tick=0,
                plan=[Step(resource_id="jbd2_log", hold_ticks=3), Step(resource_id="page_cache", hold_ticks=3)],
            ),
            Process(
                id="kworker_5",
                name="kworker/mkdir-5",
                priority=0,
                timestamp=5,
                arrival_tick=0,
                plan=[Step(resource_id="page_cache", hold_ticks=3), Step(resource_id="inode_var", hold_ticks=3)],
            ),
        ],
        resources=[
            Resource(id="inode_var", name="Inode /var", instances=1, order=1),
            Resource(id="dcache", name="Dentry Cache Lock", instances=1, order=2),
            Resource(id="inode_tmp", name="Inode /tmp", instances=1, order=3),
            Resource(id="jbd2_log", name="ext4 Journal (jbd2)", instances=1, order=4),
            Resource(id="page_cache", name="Page Cache Mutex", instances=1, order=5),
        ],
        default_max_ticks=500,
    ),
    Preset(
        name="vm_swap_paging_deadlock",
        description="Four OS virtual memory tasks locking page tables, swap cache, NVMe DMA ring, and TLB bus in a circular wait.",
        processes=[
            Process(
                id="kswapd",
                name="kswapd0 Reclaimer",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="mmap_lock", hold_ticks=4), Step(resource_id="swap_cache", hold_ticks=4)],
            ),
            Process(
                id="page_flt",
                name="Page Fault Handler",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="swap_cache", hold_ticks=4), Step(resource_id="nvme_dma", hold_ticks=4)],
            ),
            Process(
                id="blk_mq",
                name="Block I/O Queue",
                priority=0,
                timestamp=3,
                arrival_tick=0,
                plan=[Step(resource_id="nvme_dma", hold_ticks=4), Step(resource_id="tlb_bus", hold_ticks=4)],
            ),
            Process(
                id="mmu_ctx",
                name="MMU Context Switch",
                priority=0,
                timestamp=4,
                arrival_tick=0,
                plan=[Step(resource_id="tlb_bus", hold_ticks=4), Step(resource_id="mmap_lock", hold_ticks=4)],
            ),
        ],
        resources=[
            Resource(id="mmap_lock", name="Page Table (mmap_lock)", instances=1, order=1),
            Resource(id="swap_cache", name="Swap Cache Lock", instances=1, order=2),
            Resource(id="nvme_dma", name="NVMe DMA Ring", instances=1, order=3),
            Resource(id="tlb_bus", name="TLB Shootdown Bus", instances=1, order=4),
        ],
        default_max_ticks=500,
    ),
    Preset(
        name="network_socket_dma_contention",
        description="Six concurrent OS network worker threads contending for the kernel socket buffer pool and NIC TX ring.",
        processes=[
            Process(
                id=f"httpd_{i}",
                name=f"httpd Worker {i}",
                priority=0,
                timestamp=i,
                arrival_tick=0,
                plan=[Step(resource_id="sk_buff", hold_ticks=3), Step(resource_id="nic_tx", hold_ticks=3)],
            )
            for i in range(1, 7)
        ],
        resources=[
            Resource(id="sk_buff", name="Socket Buffer (sk_buff)", instances=1, order=1),
            Resource(id="nic_tx", name="NIC TX Ring (eth0)", instances=1, order=2),
        ],
        default_max_ticks=300,
    ),
    Preset(
        name="rt_kernel_preemption_starvation",
        description="High-priority real-time IRQ and audio threads repeatedly preempting a low-priority background disk indexer.",
        processes=[
            Process(
                id="irq_nvme",
                name="RT IRQ Handler",
                priority=10,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="pci_bus", hold_ticks=2), Step(resource_id="ahci_ctrl", hold_ticks=2)],
            ),
            Process(
                id="rt_audio",
                name="RT Audio DMA",
                priority=10,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="pci_bus", hold_ticks=2), Step(resource_id="ahci_ctrl", hold_ticks=2)],
            ),
            Process(
                id="updatedb",
                name="Background Indexer",
                priority=1,
                timestamp=3,
                arrival_tick=0,
                plan=[Step(resource_id="pci_bus", hold_ticks=2), Step(resource_id="ahci_ctrl", hold_ticks=2)],
            ),
        ],
        resources=[
            Resource(id="pci_bus", name="PCIe Bus Mutex", instances=1, order=1),
            Resource(id="ahci_ctrl", name="SATA/AHCI Controller", instances=1, order=2),
        ],
        default_max_ticks=200,
    ),
    Preset(
        name="assignment2_q22_preemption",
        description="CSC-203 Assignment 2, Q22: Preemptive allocation policy (breaks No Preemption). Models threads T0 (holds 2,2,1), T1 (holds 1,0,1), and T2 (requests 2,0,0) across A/B/C pools (orig. Available = 4,2,2; 1 contended slot each) so T2 preempts A from blocked T0.",
        processes=[
            Process(
                id="T0",
                name="Thread T0 (holds 2,2,1)",
                priority=1,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="A", hold_ticks=3), Step(resource_id="C", hold_ticks=2)],
            ),
            Process(
                id="T1",
                name="Thread T1 (holds 1,0,1)",
                priority=2,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="C", hold_ticks=2), Step(resource_id="B", hold_ticks=2)],
            ),
            Process(
                id="T2",
                name="Thread T2 (requests 2,0,0)",
                priority=5,
                timestamp=3,
                arrival_tick=1,
                plan=[Step(resource_id="A", hold_ticks=2)],
            ),
        ],
        resources=[
            Resource(id="A", name="Resource A (4 total, 1 contended)", instances=1, order=1),
            Resource(id="B", name="Resource B (2 total, 1 contended)", instances=1, order=2),
            Resource(id="C", name="Resource C (2 total, 1 contended)", instances=1, order=3),
        ],
        default_max_ticks=40,
    ),
    # -----------------------------------------------------------------------
    # Algorithm-specific showcase presets (compact & presentation-ready)
    # -----------------------------------------------------------------------
    Preset(
        name="wait_die_legacy_batch",
        description="Best for Wait-Die: P1 (ts=2) holds Printer first; older P2 (ts=1) waits safely while younger P3 (ts=3) dies and retries with its original timestamp.",
        recommended_algorithm=AlgorithmName.WAIT_DIE,
        processes=[
            Process(
                id="P1",
                name="Job A (Young)",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2)],
            ),
            Process(
                id="P2",
                name="Job B (Old)",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2)],
            ),
            Process(
                id="P3",
                name="Job C (Younger)",
                priority=0,
                timestamp=3,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Printer", instances=1, order=1),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="wound_wait_kernel_upgrade",
        description="Best for Wound-Wait: young P1 (ts=3) grabs GPU first; older P2 (ts=1) arrives at tick 1 and preempts (wounds) P1 while P3 (ts=2) waits.",
        recommended_algorithm=AlgorithmName.WOUND_WAIT,
        processes=[
            Process(
                id="P1",
                name="User Job (Young)",
                priority=0,
                timestamp=3,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2)],
            ),
            Process(
                id="P2",
                name="OS Task (Old)",
                priority=0,
                timestamp=1,
                arrival_tick=1,
                plan=[Step(resource_id="R1", hold_ticks=2)],
            ),
            Process(
                id="P3",
                name="Log Job (Mid)",
                priority=0,
                timestamp=2,
                arrival_tick=1,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="GPU", instances=1, order=1),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="no_wait_fast_cache_reads",
        description="Best for No-Wait: two short 1-tick cache requests collide — P2 aborts immediately with zero waiting and retries cleanly.",
        recommended_algorithm=AlgorithmName.NO_WAIT,
        processes=[
            Process(
                id="P1",
                name="API Req 1",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
            Process(
                id="P2",
                name="API Req 2",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Cache", instances=1, order=1),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="conservative_2pl_atomic_tx",
        description="Best for Conservative 2PL: P1 locks {R1, R2} atomically. P2 requests FREE R3 first, sees R2 is busy in its plan {R3, R2}, and waits holding NOTHING (never holds half its locks).",
        recommended_algorithm=AlgorithmName.CONSERVATIVE_2PL,
        processes=[
            Process(
                id="P1",
                name="Transfer TX",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2), Step(resource_id="R2", hold_ticks=2)],
            ),
            Process(
                id="P2",
                name="Audit TX",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R3", hold_ticks=1), Step(resource_id="R2", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Account DB", instances=1, order=0),
            Resource(id="R2", name="Ledger Log", instances=1, order=0),
            Resource(id="R3", name="Audit Cache", instances=1, order=0),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="hierarchical_ordered_locks",
        description="Best for Hierarchical Locking: both ops lock strictly in order (#1 Folder → #2 File) and finish in 5 ticks with zero aborts.",
        recommended_algorithm=AlgorithmName.HIERARCHICAL,
        processes=[
            Process(
                id="P1",
                name="Write Op",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1), Step(resource_id="R2", hold_ticks=1)],
            ),
            Process(
                id="P2",
                name="Rename Op",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1), Step(resource_id="R2", hold_ticks=2)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Folder Lock", instances=1, order=1),
            Resource(id="R2", name="File Lock", instances=1, order=2),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="havenders_hybrid_fs_ops",
        description="Best for HaVenders: P1 locks {R1, R2} atomically. P2 requests FREE R3 first, sees R2 is busy (Request All + Release on Deny, Ascending Order off), and aborts holding NOTHING.",
        recommended_algorithm=AlgorithmName.HAVENDERS,
        recommended_params={
            "havender_request_all": True,
            "havender_release_on_deny": True,
            "havender_ascending_order": False,
        },
        processes=[
            Process(
                id="P1",
                name="Mount Task",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2), Step(resource_id="R2", hold_ticks=2)],
            ),
            Process(
                id="P2",
                name="Sync Task",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R3", hold_ticks=1), Step(resource_id="R2", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Disk", instances=1, order=0),
            Resource(id="R2", name="Buffer", instances=1, order=0),
            Resource(id="R3", name="Cache", instances=1, order=0),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="timeout_based_rpc_lease",
        description="Best for Timeout-Based: P1 holds Network for 3 ticks; P2 waits with timeout=2, aborts cleanly, and finishes on retry in 5 ticks.",
        recommended_algorithm=AlgorithmName.TIMEOUT_BASED,
        recommended_params={"timeout": 2},
        processes=[
            Process(
                id="P1",
                name="Long Sync",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=3)],
            ),
            Process(
                id="P2",
                name="Quick Ping",
                priority=0,
                timestamp=2,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Network", instances=1, order=1),
        ],
        default_max_ticks=40,
    ),
    Preset(
        name="randomized_backoff_bus_arbitration",
        description="Best for Randomized Backoff: three equal-timestamp peers collide on Shared Bus; seeded random backoff [1, 3]t spreads retries to finish in 5 ticks.",
        recommended_algorithm=AlgorithmName.RANDOMIZED_BACKOFF,
        recommended_params={"backoff_min": 1, "backoff_max": 3},
        processes=[
            Process(
                id="P1",
                name="Node 1",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
            Process(
                id="P2",
                name="Node 2",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
            Process(
                id="P3",
                name="Node 3",
                priority=0,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="Shared Bus", instances=1, order=1),
        ],
        default_max_ticks=50,
    ),
    Preset(
        name="resource_preemption_realtime_qos",
        description="Best for Resource Preemption: Low Job (prio=1) holds CPU first; High IRQ (prio=10) arrives at tick 1 and preempts it with aging enabled (threshold=2).",
        recommended_algorithm=AlgorithmName.RESOURCE_PREEMPTION,
        recommended_params={
            "aging_enabled": True,
            "aging_threshold": 2,
            "priorities": {
                "P1": 1,
                "P2": 10,
            },
        },
        processes=[
            Process(
                id="P1",
                name="Low Job",
                priority=1,
                timestamp=1,
                arrival_tick=0,
                plan=[Step(resource_id="R1", hold_ticks=2)],
            ),
            Process(
                id="P2",
                name="High IRQ",
                priority=10,
                timestamp=2,
                arrival_tick=1,
                plan=[Step(resource_id="R1", hold_ticks=1)],
            ),
        ],
        resources=[
            Resource(id="R1", name="CPU Core", instances=1, order=1),
        ],
        default_max_ticks=40,
    ),
]