"""Tick-based simulation engine for DeadlockLab.

Orchestrates a tick-by-tick deadlock prevention simulation:

- Processes arrive at their arrival_tick and execute a plan of resource
  requests step by step.
- Each request is adjudicated by the configured algorithm through
  ``algorithm.on_request(...)`` which returns GRANT / WAIT / ABORT /
  PREEMPT(victim).
- Holding times are counted down each tick; resources are released when
  the hold expires.
- Aborted processes release all resources and restart after a delay,
  keeping their ORIGINAL timestamp.
- A RAG snapshot is recorded every tick.
- Deadlock (cycle in the RAG) and livelock (no progress for N ticks)
  halt the simulation.
- Output: SimulationResult {logs, snapshots, per-process stats}.
"""

import random
import uuid
from typing import Optional, List, Dict, Any

from app.models import (
    SimulationConfig,
    SimulationResult,
    LogEntry,
    EventType,
    Snapshot,
    ProcessStats,
    AlgorithmName,
)
from app.rag import ResourceAllocationGraph, detect_cycle
from app.algorithms.base import (
    BaseDeadlockAlgorithm,
    Decision,
    DecisionType,
    AlgorithmContext,
)


class SimulationEngine:
    """Drives a deterministic tick-based deadlock-prevention simulation."""

    LIVELOCK_WINDOW = 20

    def __init__(self, config: SimulationConfig) -> None:
        self.config = config
        self.simulation_id = f"sim-{uuid.uuid4().hex[:8]}"
        self.tick: int = 0
        self.rng = random.Random(config.seed)

        self.resources: Dict[str, Any] = {r.id: r for r in config.resources}
        self.processes: Dict[str, Any] = {p.id: p for p in config.processes}

        self.resource_holders: Dict[str, Dict[str, int]] = {
            r.id: {} for r in config.resources
        }
        self.resource_waiters: Dict[str, List[str]] = {
            r.id: [] for r in config.resources
        }

        self.process_status: Dict[str, str] = {}
        self.process_step_idx: Dict[str, int] = {}
        self.process_hold_ticks_left: Dict[str, int] = {}
        self.process_held: Dict[str, List[str]] = {}
        self.process_waiting_for: Dict[str, Optional[str]] = {}
        self.process_abort_delay: Dict[str, int] = {}
        self.process_wait_ticks: Dict[str, int] = {}

        for p in config.processes:
            self.process_status[p.id] = "arrived"
            self.process_step_idx[p.id] = 0
            self.process_hold_ticks_left[p.id] = 0
            self.process_held[p.id] = []
            self.process_waiting_for[p.id] = None
            self.process_abort_delay[p.id] = 0
            self.process_wait_ticks[p.id] = 0

        self.stats: Dict[str, ProcessStats] = {
            p.id: ProcessStats(process_id=p.id) for p in config.processes
        }

        self.rag = ResourceAllocationGraph()
        for p in config.processes:
            self.rag.add_process(p.id)
        for r in config.resources:
            self.rag.add_resource(r.id, r.instances)

        self.algorithm = self._instantiate_algorithm()

        self.logs: List[LogEntry] = []
        self.snapshots: List[Snapshot] = []
        self.deadlock_ticks: List[int] = []
        self.total_deadlocks: int = 0
        self.ticks_without_progress: int = 0

    def _instantiate_algorithm(self) -> BaseDeadlockAlgorithm:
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

        mapping: Dict[AlgorithmName, type] = {
            AlgorithmName.WAIT_DIE: wait_die.WaitDieAlgorithm,
            AlgorithmName.WOUND_WAIT: wound_wait.WoundWaitAlgorithm,
            AlgorithmName.NO_WAIT: no_wait.NoWaitAlgorithm,
            AlgorithmName.CONSERVATIVE_2PL: conservative_2pl.Conservative2PLAlgorithm,
            AlgorithmName.HIERARCHICAL: hierarchical.HierarchicalAlgorithm,
            AlgorithmName.HAVENDERS: havenders.HavendersAlgorithm,
            AlgorithmName.TIMEOUT_BASED: timeout_based.TimeoutBasedAlgorithm,
            AlgorithmName.RANDOMIZED_BACKOFF: randomized_backoff.RandomizedBackoffAlgorithm,
            AlgorithmName.RESOURCE_PREEMPTION: resource_preemption.ResourcePreemptionAlgorithm,
        }

        cls = mapping[self.config.algorithm]
        return cls(seed=self.config.seed, params=self.config.params.model_dump())

    def _log(
        self,
        tick: int,
        type: EventType,
        process_id: str,
        resource_id: Optional[str],
        message: str,
    ) -> None:
        self.logs.append(
            LogEntry(
                tick=tick,
                type=type,
                process_id=process_id,
                resource_id=resource_id,
                message=message,
            )
        )
        if type == EventType.REQUEST:
            self.stats[process_id].requests_made += 1
        elif type == EventType.GRANT:
            self.stats[process_id].grants_received += 1
        elif type == EventType.ABORT:
            self.stats[process_id].aborts += 1
        elif type == EventType.PREEMPT:
            self.stats[process_id].preemptions += 1
        elif type == EventType.WAIT:
            self.stats[process_id].waits += 1

    def _mark_progress(self) -> None:
        self.ticks_without_progress = 0

    def _release_all(self, process_id: str) -> None:
        for resource_id in list(self.process_held[process_id]):
            self._release_resource(process_id, resource_id, force=True)
        # Also remove from any wait queue and clear RAG request edges so an
        # aborted waiting process disappears from waiting_processes and request_edges.
        for resource_id, waiters in self.resource_waiters.items():
            if process_id in waiters:
                waiters.remove(process_id)
                self.rag.remove_request_edge(process_id, resource_id)
        waiting_for = self.process_waiting_for.get(process_id)
        if waiting_for:
            self.rag.remove_request_edge(process_id, waiting_for)
        self.process_held[process_id] = []
        self.process_waiting_for[process_id] = None
        self.process_hold_ticks_left[process_id] = 0

    def _uses_atomic_acquire(self) -> bool:
        """True when the algorithm acquires all planned resources atomically upfront."""
        return self.config.algorithm == AlgorithmName.CONSERVATIVE_2PL or (
            self.config.algorithm == AlgorithmName.HAVENDERS
            and bool(self.config.params.havender_request_all)
        )

    def _resource_allocation_maps(self) -> tuple[Dict[str, int], Dict[str, int]]:
        instances = {rid: r.instances for rid, r in self.resources.items()}
        allocated = {
            rid: sum(holders.values())
            for rid, holders in self.resource_holders.items()
        }
        return instances, allocated

    def _grant_atomic_set(self, process_id: str, from_wait_queue: bool = False) -> None:
        """Atomically grant every unique resource in the process's plan."""
        p = self.processes[process_id]
        unique_rids = list(dict.fromkeys(s.resource_id for s in p.plan))
        max_hold = max((s.hold_ticks for s in p.plan), default=1)
        for rid in unique_rids:
            holders = self.resource_holders[rid]
            holders[process_id] = holders.get(process_id, 0) + 1
            self.rag.add_assignment_edge(rid, process_id)
            self.process_held[process_id].append(rid)
            suffix = " (from wait queue, atomic set)" if from_wait_queue else " (atomic set)"
            self._log(
                self.tick,
                EventType.GRANT,
                process_id,
                rid,
                f"{process_id} granted {rid}{suffix}",
            )
            self.stats[process_id].grants_received += 1
        self.process_status[process_id] = "holding"
        self.process_waiting_for[process_id] = None
        self.process_hold_ticks_left[process_id] = max_hold
        self.process_step_idx[process_id] = len(p.plan)
        self._mark_progress()

    def _release_resource(
        self,
        process_id: str,
        resource_id: str,
        force: bool = False,
        notify_waiters: bool = True,
    ) -> None:
        holders = self.resource_holders[resource_id]
        if process_id in holders:
            # A process may hold multiple instances of the same resource;
            # only drop the holder/RAG edge when its last instance goes.
            remaining = holders[process_id] - 1
            if remaining > 0:
                holders[process_id] = remaining
            else:
                del holders[process_id]
                self.rag.remove_assignment_edge(resource_id, process_id)
            held = self.process_held.get(process_id)
            if held is not None and resource_id in held:
                held.remove(resource_id)
            self._log(
                self.tick,
                EventType.RELEASE,
                process_id,
                resource_id,
                f"{process_id} released {resource_id}",
            )
            if notify_waiters:
                self._try_all_waiters()

    def _try_all_waiters(self) -> None:
        """Re-evaluate every resource's wait queue after any release.

        Needed by conservative 2PL / Havender's request-all: a process may
        be waiting for resource A because resource B was busy; when B is
        released, the process must be re-evaluated for A even though A
        itself wasn't released.
        """
        for rid in list(self.resource_waiters.keys()):
            if self.resource_waiters[rid]:
                self._try_waiters(rid)

    def _try_waiters(self, resource_id: str) -> None:
        resource = self.resources[resource_id]
        holders = self.resource_holders[resource_id]
        allocated = sum(holders.values())
        waiters = list(self.resource_waiters[resource_id])

        for pid in waiters:
            if allocated >= resource.instances:
                break
            all_instances, all_allocated = self._resource_allocation_maps()
            ctx = AlgorithmContext(
                tick=self.tick,
                requesting_process_id=pid,
                requested_resource_id=resource_id,
                requester_timestamp=self.processes[pid].timestamp,
                requester_priority=self.processes[pid].priority,
                current_holders=list(holders.keys()),
                requester_held_resources=list(self.process_held[pid]),
                resource_instances=resource.instances,
                resource_allocated_count=allocated,
                holder_timestamps={
                    hid: self.processes[hid].timestamp for hid in holders.keys()
                },
                holder_priorities={
                    hid: self.processes[hid].priority for hid in holders.keys()
                },
                planned_resources=[s.resource_id for s in self.processes[pid].plan],
                resource_orders={rid: r.order for rid, r in self.resources.items()},
                all_resource_instances=all_instances,
                all_resource_allocated=all_allocated,
            )
            decision = self.algorithm.on_request(ctx)
            if decision.type == DecisionType.GRANT:
                self.resource_waiters[resource_id].remove(pid)
                self.rag.remove_request_edge(pid, resource_id)
                if self._uses_atomic_acquire() and not self.process_held[pid]:
                    self._grant_atomic_set(pid, from_wait_queue=True)
                    allocated = sum(holders.values())
                else:
                    holders[pid] = holders.get(pid, 0) + 1
                    allocated += 1
                    self.rag.add_assignment_edge(resource_id, pid)
                    self.process_held[pid].append(resource_id)
                    self.process_status[pid] = "holding"
                    self.process_waiting_for[pid] = None
                    self.process_hold_ticks_left[pid] = self._get_hold_ticks(
                        pid, resource_id
                    )
                    self._log(
                        self.tick,
                        EventType.GRANT,
                        pid,
                        resource_id,
                        f"{pid} granted {resource_id} (from wait queue)",
                    )
                    self.stats[pid].grants_received += 1
                    self._mark_progress()
            else:
                break

    def _get_hold_ticks(self, process_id: str, resource_id: str) -> int:
        p = self.processes[process_id]
        idx = self.process_step_idx[process_id]
        if idx < len(p.plan) and p.plan[idx].resource_id == resource_id:
            return p.plan[idx].hold_ticks
        return 1

    def _request_next(self, process_id: str) -> None:
        p = self.processes[process_id]
        idx = self.process_step_idx[process_id]

        if idx >= len(p.plan):
            self.process_status[process_id] = "finished"
            self._log(
                self.tick,
                EventType.FINISH,
                process_id,
                None,
                f"{process_id} finished all steps",
            )
            self.stats[process_id].finished = True
            self.stats[process_id].finish_tick = self.tick
            self._mark_progress()
            return

        step = p.plan[idx]
        resource_id = step.resource_id

        all_instances, all_allocated = self._resource_allocation_maps()
        ctx = AlgorithmContext(
            tick=self.tick,
            requesting_process_id=process_id,
            requested_resource_id=resource_id,
            requester_timestamp=p.timestamp,
            requester_priority=p.priority,
            current_holders=list(self.resource_holders[resource_id].keys()),
            requester_held_resources=list(self.process_held[process_id]),
            resource_instances=self.resources[resource_id].instances,
            resource_allocated_count=sum(
                self.resource_holders[resource_id].values()
            ),
            holder_timestamps={
                hid: self.processes[hid].timestamp
                for hid in self.resource_holders[resource_id].keys()
            },
            holder_priorities={
                hid: self.processes[hid].priority
                for hid in self.resource_holders[resource_id].keys()
            },
            planned_resources=[s.resource_id for s in p.plan],
            resource_orders={rid: r.order for rid, r in self.resources.items()},
            all_resource_instances=all_instances,
            all_resource_allocated=all_allocated,
        )

        self._log(
            self.tick,
            EventType.REQUEST,
            process_id,
            resource_id,
            f"{process_id} requests {resource_id}",
        )

        decision = self.algorithm.on_request(ctx)

        if decision.type == DecisionType.GRANT:
            if self._uses_atomic_acquire() and not self.process_held[process_id]:
                self._grant_atomic_set(process_id)
            else:
                self._grant(process_id, resource_id)
        elif decision.type == DecisionType.WAIT:
            self._wait(process_id, resource_id, decision.message)
        elif decision.type == DecisionType.ABORT:
            self._abort(process_id, decision.message)
        elif decision.type == DecisionType.PREEMPT:
            victim = decision.victim_id or ""
            self._preempt(process_id, resource_id, victim)

    def _grant(self, process_id: str, resource_id: str) -> None:
        holders = self.resource_holders[resource_id]
        holders[process_id] = holders.get(process_id, 0) + 1
        self.rag.add_assignment_edge(resource_id, process_id)
        self.process_held[process_id].append(resource_id)
        self.process_status[process_id] = "holding"
        self.process_waiting_for[process_id] = None
        self.process_hold_ticks_left[process_id] = self._get_hold_ticks(
            process_id, resource_id
        )
        self._log(
            self.tick,
            EventType.GRANT,
            process_id,
            resource_id,
            f"{process_id} granted {resource_id}",
        )
        self.stats[process_id].grants_received += 1
        self._mark_progress()

    def _wait(self, process_id: str, resource_id: str, reason: str = "") -> None:
        self.resource_waiters[resource_id].append(process_id)
        self.process_status[process_id] = "waiting"
        self.process_waiting_for[process_id] = resource_id
        self.rag.add_request_edge(process_id, resource_id)
        detail = f" ({reason})" if reason else ""
        self._log(
            self.tick,
            EventType.WAIT,
            process_id,
            resource_id,
            f"{process_id} waiting for {resource_id}{detail}",
        )
        self.stats[process_id].waits += 1

    def _abort(self, process_id: str, message: str = "") -> None:
        self._release_all(process_id)
        self.process_status[process_id] = "aborted"
        # Randomized backoff: use the algorithm's backoff_for to set delay
        if hasattr(self.algorithm, "backoff_for"):
            self.process_abort_delay[process_id] = self.algorithm.backoff_for(
                process_id, self.tick
            )
        else:
            delay = self.config.params.timeout if self.config.params.timeout > 0 else 1
            self.process_abort_delay[process_id] = delay
        self._log(
            self.tick,
            EventType.ABORT,
            process_id,
            None,
            message or f"{process_id} aborted, restart in {self.process_abort_delay[process_id]} ticks",
        )
        self.stats[process_id].aborts += 1
        self._mark_progress()

    def _preempt(self, requester_id: str, resource_id: str, victim_id: str) -> None:
        holders = self.resource_holders[resource_id]
        if victim_id not in holders:
            self._grant(requester_id, resource_id)
            return

        remaining = holders[victim_id] - 1
        if remaining > 0:
            holders[victim_id] = remaining
        else:
            del holders[victim_id]
            self.rag.remove_assignment_edge(resource_id, victim_id)
        if resource_id in self.process_held[victim_id]:
            self.process_held[victim_id].remove(resource_id)
        for rid, waiters in self.resource_waiters.items():
            if victim_id in waiters:
                waiters.remove(victim_id)
                self.rag.remove_request_edge(victim_id, rid)
        self.process_status[victim_id] = "aborted"
        self.process_waiting_for[victim_id] = None
        self.process_hold_ticks_left[victim_id] = 0
        delay = self.config.params.timeout if self.config.params.timeout > 0 else 1
        self.process_abort_delay[victim_id] = delay
        self.stats[victim_id].preemptions += 1
        self.stats[victim_id].aborts += 1

        holders[requester_id] = holders.get(requester_id, 0) + 1
        self.rag.add_assignment_edge(resource_id, requester_id)
        self.process_held[requester_id].append(resource_id)
        self.process_status[requester_id] = "holding"
        self.process_waiting_for[requester_id] = None
        self.process_hold_ticks_left[requester_id] = self._get_hold_ticks(
            requester_id, resource_id
        )

        self._log(
            self.tick,
            EventType.PREEMPT,
            requester_id,
            resource_id,
            f"{requester_id} preempted {resource_id} from {victim_id}",
        )
        self._log(
            self.tick,
            EventType.ABORT,
            victim_id,
            resource_id,
            f"{victim_id} preempted and aborted, restart in {delay} ticks",
        )
        self.stats[requester_id].grants_received += 1
        self._mark_progress()

    def _restart_aborted(self) -> None:
        for pid in list(self.process_status.keys()):
            if self.process_status[pid] == "aborted":
                self.process_abort_delay[pid] -= 1
                if self.process_abort_delay[pid] <= 0:
                    self.process_status[pid] = "running"
                    self.process_abort_delay[pid] = 0
                    self._log(
                        self.tick,
                        EventType.RESTART,
                        pid,
                        None,
                        f"{pid} restarted (original timestamp {self.processes[pid].timestamp})",
                    )
                    self._mark_progress()

    def _tick_holding(self) -> None:
        # Snapshot currently holding processes first so any waiter granted
        # during a release inside this loop is NOT decremented on the same tick.
        holding_pids = [
            pid
            for pid, status in self.process_status.items()
            if status == "holding"
        ]
        released_any = False
        for pid in holding_pids:
            if self.process_status[pid] != "holding":
                continue
            self.process_hold_ticks_left[pid] -= 1
            if self.process_hold_ticks_left[pid] <= 0:
                for resource_id in list(self.process_held[pid]):
                    self._release_resource(pid, resource_id, notify_waiters=False)
                    released_any = True
                # For atomic upfront acquisition, step_idx already points to len(plan).
                if not self._uses_atomic_acquire():
                    self.process_step_idx[pid] += 1
                self.process_status[pid] = "running"
                self._mark_progress()
        if released_any:
            self._try_all_waiters()

    def _tick_waiting(self) -> None:
        for pid, status in self.process_status.items():
            if status == "waiting":
                self.process_wait_ticks[pid] += 1
                self.stats[pid].total_wait_ticks += 1

    def _check_timeouts(self) -> List[str]:
        waiting = {
            pid: self.process_waiting_for[pid] or ""
            for pid, status in self.process_status.items()
            if status == "waiting"
        }
        return self.algorithm.on_tick(self.tick, waiting)

    def _record_snapshot(self) -> None:
        # Rebuild RAG from current allocation state for a consistent snapshot
        rag = ResourceAllocationGraph.build_rag(
            processes=list(self.processes.keys()),
            resources=list(self.resources.keys()),
            holders=self.resource_holders,
            waiters=self.resource_waiters,
            resource_instances={
                rid: r.instances for rid, r in self.resources.items()
            },
        )
        cycle = detect_cycle(rag.graph)
        rag_json = rag.to_reactflow_json()

        waiting = [
            pid
            for pid, status in self.process_status.items()
            if status == "waiting"
        ]

        self.snapshots.append(
            Snapshot(
                tick=self.tick,
                nodes=rag_json["nodes"],
                request_edges=[
                    {"from": e["source"], "to": e["target"]}
                    for e in rag_json["edges"]
                    if e["data"]["edge_type"] == "request"
                ],
                hold_edges=[
                    {"from": e["source"], "to": e["target"]}
                    for e in rag_json["edges"]
                    if e["data"]["edge_type"] == "assignment"
                ],
                waiting_processes=waiting,
                rag_json=rag_json,
                cycle=cycle,
            )
        )

    def _check_deadlock(self) -> bool:
        cycle = detect_cycle(self.rag.graph)
        if cycle:
            self.total_deadlocks += 1
            self.deadlock_ticks.append(self.tick)
            cycle_str = " -> ".join(str(n) for n, _ in cycle)
            self._log(
                self.tick,
                EventType.DEADLOCK,
                "",
                None,
                f"Deadlock detected: cycle {cycle_str}",
            )
            return True
        return False

    def _tick(self) -> None:
        # 1. Arrivals
        for pid, p in self.processes.items():
            if (
                self.process_status[pid] == "arrived"
                and p.arrival_tick <= self.tick
            ):
                self.process_status[pid] = "running"

        # 2. Restarts
        self._restart_aborted()

        # 3. Release/decrement holds from previous ticks BEFORE new requests
        # so a process granted at tick k with hold_ticks=N holds for the full
        # N ticks (snapshots k .. k+N-1) and releases at tick k+N.
        self._tick_holding()

        # 4. Running processes make requests
        for pid in list(self.process_status.keys()):
            if self.process_status[pid] == "running":
                self._request_next(pid)

        # 5. Waiting ticks
        self._tick_waiting()

        # 6. Timeouts
        to_abort = self._check_timeouts()
        for pid in to_abort:
            if self.process_status[pid] == "waiting":
                self._abort(pid, "timeout")

        # 7. Snapshot
        self._record_snapshot()

        # 8. Deadlock check
        deadlocked = self._check_deadlock()

        # 9. Progress tracking. Ticks where every unfinished process is
        # simply still waiting to arrive are not "no progress" — counting
        # them would falsely declare livelock before a late process starts.
        if not deadlocked:
            statuses = self.process_status.values()
            awaiting_arrival_only = any(s == "arrived" for s in statuses) and not any(
                s not in ("arrived", "finished") for s in statuses
            )
            if not awaiting_arrival_only:
                self.ticks_without_progress += 1

        self.tick += 1

    def _should_stop(self) -> bool:
        if all(s == "finished" for s in self.process_status.values()):
            return True
        if self.deadlock_ticks:
            return True
        if self.ticks_without_progress >= self.LIVELOCK_WINDOW:
            return True
        return False

    def run(self) -> SimulationResult:
        while self.tick < self.config.max_ticks:
            self._tick()
            if self._should_stop():
                break

        if all(s == "finished" for s in self.process_status.values()):
            reason = "completed"
        elif self.deadlock_ticks:
            reason = "deadlock"
        elif self.ticks_without_progress >= self.LIVELOCK_WINDOW:
            reason = "livelock"
        else:
            reason = "max_ticks"

        return SimulationResult(
            simulation_id=self.simulation_id,
            algorithm=self.config.algorithm.value,
            total_ticks=self.tick,
            total_events=len(self.logs),
            total_deadlocks=self.total_deadlocks,
            deadlock_ticks=self.deadlock_ticks,
            stopped_reason=reason,
            logs=self.logs,
            snapshots=self.snapshots,
            process_stats=self.stats,
        )