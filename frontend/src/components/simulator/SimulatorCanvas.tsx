"use client";

import * as React from "react";
import "@xyflow/react/dist/style.css";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useNodesState,
  useEdgesState,
  useReactFlow,
  Handle,
  Position,
  type Node,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { cn } from "../../lib/utils";
import { AlertTriangle, Cpu, Database, Maximize2, RotateCw } from "lucide-react";
import { useSimStore } from "../../store/simStore";
import type { LogEntry, Snapshot } from "../../api/client";

interface SimulatorCanvasProps {
  className?: string;
}

const PROCESS_STATUS_STYLE: Record<
  string,
  { dot: string; badge: string; label: string; border: string; avatar: string; glow: string }
> = {
  holding: {
    dot: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "Holding",
    border: "border-emerald-300",
    avatar: "bg-emerald-600 text-white",
    glow: "shadow-[0_2px_10px_rgba(16,185,129,0.14)]",
  },
  running: {
    dot: "bg-blue-500",
    badge: "bg-blue-50 text-blue-700 border-blue-200",
    label: "Running",
    border: "border-blue-300",
    avatar: "bg-blue-600 text-white",
    glow: "shadow-[0_2px_10px_rgba(37,99,235,0.14)]",
  },
  waiting: {
    dot: "bg-amber-500",
    badge: "bg-amber-50 text-amber-700 border-amber-200",
    label: "Waiting",
    border: "border-amber-300",
    avatar: "bg-amber-500 text-white",
    glow: "shadow-[0_2px_10px_rgba(217,119,6,0.16)]",
  },
  aborted: {
    dot: "bg-red-500",
    badge: "bg-red-50 text-red-700 border-red-200",
    label: "Aborted",
    border: "border-red-300",
    avatar: "bg-red-600 text-white",
    glow: "shadow-[0_2px_10px_rgba(220,38,38,0.16)]",
  },
  finished: {
    dot: "bg-indigo-500",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200",
    label: "Finished",
    border: "border-indigo-200",
    avatar: "bg-indigo-600 text-white",
    glow: "shadow-[0_2px_8px_rgba(79,70,229,0.12)]",
  },
  arrived: {
    dot: "bg-slate-400",
    badge: "bg-slate-100 text-slate-600 border-slate-200",
    label: "Arrived",
    border: "border-slate-200",
    avatar: "bg-slate-600 text-white",
    glow: "shadow-[0_2px_8px_rgba(15,23,42,0.06)]",
  },
  ready: {
    dot: "bg-blue-400",
    badge: "bg-slate-50 text-slate-600 border-slate-200",
    label: "Planned",
    border: "border-slate-200",
    avatar: "bg-gradient-to-br from-blue-600 to-indigo-600 text-white",
    glow: "shadow-[0_2px_10px_rgba(15,23,42,0.07)]",
  },
};

const ProcessNode = React.memo(({ data }: { data: any }) => {
  const {
    id,
    label,
    status,
    restarts,
    isInCycle,
    isSelected,
    priority,
    timestamp,
    arrivalTick,
    planSummary,
  } = data;
  const st = PROCESS_STATUS_STYLE[status] ?? PROCESS_STATUS_STYLE.ready;

  return (
    <div
      className={cn(
        "group relative flex flex-col gap-1.5 px-3 py-2 rounded-2xl border bg-white/95 backdrop-blur-sm transition-shadow duration-150 min-w-[204px] max-w-[250px] select-none cursor-grab active:cursor-grabbing",
        "hover:shadow-md",
        isInCycle
          ? "border-red-500 ring-4 ring-red-500/20 shadow-[0_4px_16px_rgba(220,38,38,0.22)]"
          : cn(st.border, st.glow),
        isSelected && !isInCycle && "ring-4 ring-primary/20 border-primary"
      )}
    >
      <div className="flex items-center gap-2.5">
        {/* Circular Process Avatar */}
        <div
          className={cn(
            "relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-bold uppercase shadow-sm",
            isInCycle ? "bg-red-600 text-white" : st.avatar
          )}
        >
          {String(id).slice(0, 3)}
          <span
            className={cn(
              "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white",
              isInCycle ? "bg-red-500 animate-pulse" : st.dot
            )}
          />
        </div>

        {/* Name & Status */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-xs font-semibold text-slate-900 truncate leading-none" title={label}>
            {label}
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "inline-flex items-center px-1.5 py-[1px] rounded-full border text-[10px] font-medium leading-tight",
                isInCycle ? "bg-red-50 text-red-700 border-red-200" : st.badge
              )}
            >
              {isInCycle ? "Deadlock" : st.label}
            </span>
            <span className="font-mono text-[9.5px] text-slate-400 truncate">{id}</span>
            {restarts > 0 && (
              <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-red-600 font-semibold ml-auto">
                <RotateCw className="h-2.5 w-2.5" />
                {restarts}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Live Process Attributes (Priority, Timestamp, Arrival, Plan Hold Time) */}
      {(priority !== undefined || timestamp !== undefined || arrivalTick !== undefined) && (
        <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-100 font-mono text-[9.5px] text-slate-600 tabular-nums">
          {priority !== undefined && (
            <span className="px-1.5 py-[1px] rounded bg-slate-100 border border-slate-200/80" title="Priority">
              P:{priority}
            </span>
          )}
          {timestamp !== undefined && (
            <span className="px-1.5 py-[1px] rounded bg-slate-100 border border-slate-200/80" title="Timestamp">
              TS:{timestamp}
            </span>
          )}
          {arrivalTick !== undefined && (
            <span className="px-1.5 py-[1px] rounded bg-slate-100 border border-slate-200/80" title="Arrival tick">
              Arr:{arrivalTick}
            </span>
          )}
        </div>
      )}

      {planSummary && (
        <div
          className="font-mono text-[9.5px] text-slate-500 truncate px-1.5 py-[2px] rounded bg-blue-50/60 border border-blue-100"
          title={planSummary}
        >
          {planSummary}
        </div>
      )}

      {/* Request outgoing (Process -> Resource) */}
      <Handle
        id="req-out"
        type="source"
        position={Position.Right}
        style={{ top: "30%" }}
        className="!w-2.5 !h-2.5 !bg-amber-500 !border-2 !border-white !shadow-sm"
      />
      {/* Hold incoming (Resource -> Process) */}
      <Handle
        id="hold-in"
        type="target"
        position={Position.Right}
        style={{ top: "70%" }}
        className="!w-2.5 !h-2.5 !bg-emerald-600 !border-2 !border-white !shadow-sm"
      />
    </div>
  );
});
ProcessNode.displayName = "ProcessNode";

const ResourceNode = React.memo(({ data }: { data: any }) => {
  const { id, label, instances = 1, held = 0, waiting = 0, order, isInCycle, isSelected } = data;
  const dotCount = Math.min(instances, 8);
  const full = held >= instances && instances > 0;

  return (
    <div
      className={cn(
        "group relative flex flex-col gap-2 px-3 py-2.5 rounded-xl border bg-white/95 backdrop-blur-sm transition-all duration-150 min-w-[172px] max-w-[218px] select-none cursor-pointer",
        "hover:-translate-y-0.5 hover:shadow-md",
        isInCycle
          ? "border-red-500 ring-4 ring-red-500/20 shadow-[0_4px_16px_rgba(220,38,38,0.22)]"
          : full
          ? "border-emerald-300 shadow-[0_2px_10px_rgba(16,185,129,0.12)]"
          : "border-slate-200 shadow-[0_2px_10px_rgba(15,23,42,0.07)]",
        isSelected && !isInCycle && "ring-4 ring-primary/20 border-primary"
      )}
    >
      <div className="flex items-center gap-2">
        <div
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
            isInCycle
              ? "bg-red-50 border-red-200 text-red-600"
              : full
              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-slate-50 border-slate-200 text-slate-600"
          )}
        >
          <Database className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-slate-900 truncate leading-tight">
            {label}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="font-mono text-[10px] text-slate-500 uppercase">{id}</span>
            {order !== undefined && (
              <span className="font-mono text-[9.5px] px-1 py-0 rounded bg-slate-100 text-slate-500 border border-slate-200/80">
                #{order}
              </span>
            )}
          </div>
        </div>
        <span
          className={cn(
            "font-mono text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md border shrink-0 tabular-nums",
            isInCycle
              ? "bg-red-50 text-red-700 border-red-200"
              : full
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-slate-50 text-slate-600 border-slate-200"
          )}
        >
          {held}/{instances}
        </span>
      </div>

      {/* Tactile Allocation Slots */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-1 flex-wrap" title={`${held}/${instances} instances allocated`}>
          {Array.from({ length: dotCount }, (_, i) => (
            <span
              key={i}
              className={cn(
                "w-3.5 h-2 rounded-[3px] border transition-colors",
                i < held
                  ? isInCycle
                    ? "bg-red-500 border-red-600"
                    : "bg-emerald-500 border-emerald-600"
                  : "bg-slate-100 border-slate-200"
              )}
            />
          ))}
          {instances > 8 && (
            <span className="text-[10px] font-mono text-slate-400">+{instances - 8}</span>
          )}
        </div>
        {waiting > 0 && (
          <span className="px-1.5 py-[1px] rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-mono font-medium shrink-0">
            {waiting} wait
          </span>
        )}
      </div>

      {/* Request incoming (Process -> Resource) */}
      <Handle
        id="req-in"
        type="target"
        position={Position.Left}
        style={{ top: "30%" }}
        className="!w-2.5 !h-2.5 !bg-amber-500 !border-2 !border-white !shadow-sm"
      />
      {/* Hold outgoing (Resource -> Process) */}
      <Handle
        id="hold-out"
        type="source"
        position={Position.Left}
        style={{ top: "70%" }}
        className="!w-2.5 !h-2.5 !bg-emerald-600 !border-2 !border-white !shadow-sm"
      />
    </div>
  );
});
ResourceNode.displayName = "ResourceNode";

function CustomRagEdge(
  props: EdgeProps & {
    stroke: string;
    strokeWidth: number;
    dash?: string;
    markerId: string;
    pillClass: string;
    edgeClassName?: string;
    haloStroke?: string;
    fallbackLabel?: string;
  }
) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    data,
    stroke,
    strokeWidth,
    dash,
    markerId,
    pillClass,
    edgeClassName,
    haloStroke,
    fallbackLabel,
  } = props;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: 0.25,
  });

  const label = (data as any)?.label ?? fallbackLabel;

  return (
    <>
      {haloStroke && (
        <path
          d={edgePath}
          fill="none"
          stroke={haloStroke}
          strokeWidth={strokeWidth + 6}
          strokeLinecap="round"
          className="pointer-events-none"
        />
      )}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={`url(#${markerId})`}
        className={edgeClassName}
        style={{
          stroke,
          strokeWidth,
          strokeDasharray: dash,
          strokeLinecap: "round",
        }}
      />
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: "none",
            }}
            className={cn(
              "px-1.5 py-[1px] rounded-full text-[9.5px] font-mono font-semibold border shadow-sm backdrop-blur-sm tracking-tight",
              pillClass
            )}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const RequestEdge = (props: EdgeProps) => (
  <CustomRagEdge
    {...props}
    stroke="#d97706"
    strokeWidth={2.2}
    dash="6 4"
    edgeClassName="rag-edge-request"
    markerId="rag-arrow-request"
    pillClass="bg-amber-50/95 text-amber-800 border-amber-300/80"
    fallbackLabel="waits"
  />
);

const HoldEdge = (props: EdgeProps) => (
  <CustomRagEdge
    {...props}
    stroke="#059669"
    strokeWidth={2.5}
    markerId="rag-arrow-hold"
    pillClass="bg-emerald-50/95 text-emerald-800 border-emerald-300/80"
    fallbackLabel="holds"
  />
);

const CycleEdge = (props: EdgeProps) => (
  <CustomRagEdge
    {...props}
    stroke="#dc2626"
    strokeWidth={3.2}
    haloStroke="rgba(220, 38, 38, 0.18)"
    edgeClassName="rag-edge-cycle"
    markerId="rag-arrow-cycle"
    pillClass="bg-red-600 text-white border-red-700"
    fallbackLabel="deadlock"
  />
);

const PreviewEdge = (props: EdgeProps) => (
  <CustomRagEdge
    {...props}
    stroke="#94a3b8"
    strokeWidth={1.6}
    dash="4 4"
    markerId="rag-arrow-preview"
    pillClass="bg-white/95 text-slate-500 border-slate-200"
  />
);

const nodeTypes = {
  process: ProcessNode,
  resource: ResourceNode,
};

const edgeTypes = {
  request: RequestEdge,
  hold: HoldEdge,
  cycle: CycleEdge,
  preview: PreviewEdge,
};

/** Extract cycle node IDs and directed edge pairs from backend cycle (string[] or string[][]). */
function parseCycle(cycle: Snapshot["cycle"]): {
  cycleNodes: Set<string>;
  cycleEdges: Set<string>;
  cyclePaths: string[][];
} {
  const cycleNodes = new Set<string>();
  const cycleEdges = new Set<string>();
  const cyclePaths: string[][] = [];

  if (!cycle || cycle.length === 0) {
    return { cycleNodes, cycleEdges, cyclePaths };
  }

  const paths: string[][] = Array.isArray(cycle[0])
    ? (cycle as string[][])
    : [cycle as string[]];

  for (const path of paths) {
    if (!Array.isArray(path) || path.length === 0) continue;
    cyclePaths.push(path);
    for (let i = 0; i < path.length; i++) {
      cycleNodes.add(path[i]);
      if (i < path.length - 1) {
        cycleEdges.add(`${path[i]}->${path[i + 1]}`);
      }
    }
  }

  return { cycleNodes, cycleEdges, cyclePaths };
}

/** Derive process status & restarts up to `tick` from logs + snapshot edges. */
function deriveProcessStateAtTick(
  processIds: string[],
  tick: number,
  snapshot: Snapshot,
  logs?: LogEntry[]
): Record<string, { status: string; restarts: number }> {
  const map: Record<string, { status: string; restarts: number }> = {};
  for (const pid of processIds) {
    map[pid] = { status: "arrived", restarts: 0 };
  }

  if (logs) {
    for (const log of logs) {
      if (log.tick > tick || !log.process_id) continue;
      const entry = map[log.process_id] ?? { status: "arrived", restarts: 0 };
      switch (log.type) {
        case "REQUEST":
          if (entry.status !== "finished") entry.status = "running";
          break;
        case "GRANT":
          entry.status = "holding";
          break;
        case "WAIT":
          entry.status = "waiting";
          break;
        case "ABORT":
          entry.status = "aborted";
          entry.restarts += 1;
          break;
        case "PREEMPT":
          entry.status = "holding";
          break;
        case "RESTART":
          entry.status = "running";
          break;
        case "RELEASE":
          if (entry.status !== "aborted" && entry.status !== "finished") {
            entry.status = "running";
          }
          break;
        case "FINISH":
          entry.status = "finished";
          break;
      }
      map[log.process_id] = entry;
    }
  }

  // Authoritative overlay from current tick's snapshot edges
  const holdingProcs = new Set(snapshot.hold_edges?.map((e) => e.to) ?? []);
  const waitingProcs = new Set([
    ...(snapshot.waiting_processes ?? []),
    ...(snapshot.request_edges?.map((e) => e.from) ?? []),
  ]);

  for (const pid of processIds) {
    const entry = map[pid] ?? { status: "arrived", restarts: 0 };
    if (waitingProcs.has(pid)) {
      entry.status = "waiting";
    } else if (holdingProcs.has(pid)) {
      entry.status = "holding";
    }
    map[pid] = entry;
  }

  return map;
}

function formatPlanSummary(
  plan: Array<{ resource_id: string; hold_ticks: number }> | undefined,
  unordered = false
): string {
  if (!plan || plan.length === 0) return "No plan steps";
  const sep = unordered ? " + " : " → ";
  return plan.map((s) => `${s.resource_id}:${s.hold_ticks}t`).join(sep);
}

function SimulatorCanvasInner({ className }: SimulatorCanvasProps) {
  const {
    processes,
    resources,
    selectedAlgorithm,
    params,
    currentTick,
    result,
    liveSnapshot,
    isStreaming,
    isPlaying,
    selectedNodeId,
    setSelectedNodeId,
  } = useSimStore();

  const unorderedPlan =
    selectedAlgorithm === "conservative_2pl" ||
    (selectedAlgorithm === "havenders" && !params.havender_ascending_order);

  const { fitView } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const userPositionsRef = React.useRef<Map<string, { x: number; y: number }>>(new Map());
  const userMovedViewportRef = React.useRef(false);

  const snapshot: Snapshot | undefined = React.useMemo(() => {
    if (liveSnapshot) return liveSnapshot;
    if (!result?.snapshots?.length) return undefined;
    return (
      result.snapshots.find((s) => s.tick === currentTick) ??
      [...result.snapshots].reverse().find((s) => s.tick <= currentTick) ??
      result.snapshots[0]
    );
  }, [liveSnapshot, result, currentTick]);

  const isPreview = !snapshot;

  const { cycleNodes, cycleEdges, cyclePaths } = React.useMemo(
    () => parseCycle(snapshot?.cycle),
    [snapshot?.cycle]
  );

  React.useEffect(() => {
    const processById = new Map(processes.map((p) => [p.id, p]));
    const resourceById = new Map(resources.map((r) => [r.id, r]));

    // PREVIEW MODE: draw configured processes, resources & planned steps
    if (!snapshot) {
      const pCount = processes.length;
      const rCount = resources.length;
      const maxCount = Math.max(pCount, rCount, 1);
      const spacingY = maxCount >= 5 ? 116 : 124;
      const colGapX = maxCount >= 4 ? 420 : 380;
      const totalHeight = (maxCount - 1) * spacingY;
      const pStartY = 24 + (totalHeight - Math.max(0, pCount - 1) * spacingY) / 2;
      const rStartY = 24 + (totalHeight - Math.max(0, rCount - 1) * spacingY) / 2;

      const previewNodes: Node[] = [
        ...processes.map((p, idx) => ({
          id: p.id,
          type: "process",
          position: userPositionsRef.current.get(p.id) ?? { x: 40, y: pStartY + idx * spacingY },
          data: {
            id: p.id,
            label: p.name || p.id,
            status: "ready",
            restarts: 0,
            priority: p.priority,
            timestamp: p.timestamp,
            arrivalTick: p.arrival_tick,
            planSummary: formatPlanSummary(p.plan, unorderedPlan),
            isInCycle: false,
            isSelected: selectedNodeId === p.id,
          },
        })),
        ...resources.map((r, idx) => ({
          id: r.id,
          type: "resource",
          position: userPositionsRef.current.get(r.id) ?? { x: 40 + colGapX, y: rStartY + idx * spacingY },
          data: {
            id: r.id,
            label: r.name || r.id,
            instances: r.instances,
            held: 0,
            waiting: 0,
            order: unorderedPlan && r.order === 0 ? undefined : r.order,
            isInCycle: false,
            isSelected: selectedNodeId === r.id,
          },
        })),
      ];

      // Deduplicate edge labels if a process references the same resource multiple times
      const edgeStepMap = new Map<string, string[]>();
      for (const p of processes) {
        p.plan.forEach((step, idx) => {
          if (!resourceById.has(step.resource_id)) return;
          const key = `${p.id}->${step.resource_id}`;
          const list = edgeStepMap.get(key) ?? [];
          list.push(unorderedPlan ? `${step.hold_ticks}t` : `s${idx + 1}:${step.hold_ticks}t`);
          edgeStepMap.set(key, list);
        });
      }

      const previewEdges: Edge[] = Array.from(edgeStepMap.entries()).map(
        ([key, stepLabels]) => {
          const [source, target] = key.split("->");
          return {
            id: `preview-${key}`,
            source,
            target,
            sourceHandle: "req-out",
            targetHandle: "req-in",
            type: "preview",
            data: { label: stepLabels.join(", ") },
          };
        }
      );

      setNodes(previewNodes);
      setEdges(previewEdges);
      return;
    }

    // SIMULATION / LIVE STREAMING MODE
    // Always reflect live store edits (names, priority, timestamp, arrival, plan, order, instances)
    const rawNodes = snapshot.rag_json?.nodes ?? [];
    const ragProcIds: string[] = [];
    const ragResIds: string[] = [];

    for (const rn of rawNodes) {
      const d = (rn.data ?? {}) as Record<string, unknown>;
      const isProc =
        rn.type === "process" ||
        d.node_type === "process" ||
        d.type === "process";
      if (isProc) ragProcIds.push(rn.id);
      else ragResIds.push(rn.id);
    }

    // Keep current store order & include any newly added/renamed processes & resources
    const procIds = Array.from(new Set([...processes.map((p) => p.id), ...ragProcIds]));
    const resIds = Array.from(new Set([...resources.map((r) => r.id), ...ragResIds]));

    const procStates = deriveProcessStateAtTick(
      procIds,
      snapshot.tick,
      snapshot,
      result?.logs
    );

    const heldCountByRes: Record<string, number> = {};
    const waitCountByRes: Record<string, number> = {};
    for (const he of snapshot.hold_edges ?? []) {
      heldCountByRes[he.from] = (heldCountByRes[he.from] ?? 0) + 1;
    }
    for (const re of snapshot.request_edges ?? []) {
      waitCountByRes[re.to] = (waitCountByRes[re.to] ?? 0) + 1;
    }

    const maxCount = Math.max(procIds.length, resIds.length, 1);
    const spacingY = maxCount >= 5 ? 116 : 124;
    const colGapX = maxCount >= 4 ? 420 : 380;
    const totalHeight = (maxCount - 1) * spacingY;
    const pStartY = 24 + (totalHeight - Math.max(0, procIds.length - 1) * spacingY) / 2;
    const rStartY = 24 + (totalHeight - Math.max(0, resIds.length - 1) * spacingY) / 2;

    const ragNodeMap = new Map(rawNodes.map((n) => [n.id, n]));

    const builtNodes: Node[] = [
      ...procIds.map((pid, idx) => {
        const cfg = processById.get(pid);
        const st = procStates[pid] ?? { status: "arrived", restarts: 0 };
        return {
          id: pid,
          type: "process",
          position: userPositionsRef.current.get(pid) ?? { x: 40, y: pStartY + idx * spacingY },
          data: {
            id: pid,
            label: cfg?.name || pid,
            status: st.status,
            restarts: st.restarts,
            priority: cfg?.priority,
            timestamp: cfg?.timestamp,
            arrivalTick: cfg?.arrival_tick,
            planSummary: cfg ? formatPlanSummary(cfg.plan, unorderedPlan) : undefined,
            isInCycle: cycleNodes.has(pid),
            isSelected: selectedNodeId === pid,
          },
        };
      }),
      ...resIds.map((rid, idx) => {
        const cfg = resourceById.get(rid);
        const raw = ragNodeMap.get(rid);
        const rawInstances = (raw?.data as any)?.instances;
        return {
          id: rid,
          type: "resource",
          position: userPositionsRef.current.get(rid) ?? { x: 40 + colGapX, y: rStartY + idx * spacingY },
          data: {
            id: rid,
            label: cfg?.name || rid,
            instances: cfg?.instances ?? rawInstances ?? 1,
            held: heldCountByRes[rid] ?? 0,
            waiting: waitCountByRes[rid] ?? 0,
            order: unorderedPlan && cfg?.order === 0 ? undefined : cfg?.order,
            isInCycle: cycleNodes.has(rid),
            isSelected: selectedNodeId === rid,
          },
        };
      }),
    ];

    const validNodeIds = new Set(builtNodes.map((n) => n.id));
    const builtEdges: Edge[] = [];
    for (const he of snapshot.hold_edges ?? []) {
      if (!validNodeIds.has(he.from) || !validNodeIds.has(he.to)) continue;
      const key = `${he.from}->${he.to}`;
      const inCycle = cycleEdges.has(key);
      builtEdges.push({
        id: `hold-${key}`,
        source: he.from,
        target: he.to,
        sourceHandle: "hold-out",
        targetHandle: "hold-in",
        type: inCycle ? "cycle" : "hold",
        data: { label: inCycle ? "deadlock" : "holds" },
      });
    }
    for (const re of snapshot.request_edges ?? []) {
      if (!validNodeIds.has(re.from) || !validNodeIds.has(re.to)) continue;
      const key = `${re.from}->${re.to}`;
      const inCycle = cycleEdges.has(key);
      builtEdges.push({
        id: `req-${key}`,
        source: re.from,
        target: re.to,
        sourceHandle: "req-out",
        targetHandle: "req-in",
        type: inCycle ? "cycle" : "request",
        animated: !inCycle,
        data: { label: inCycle ? "deadlock" : "waits" },
      });
    }

    setNodes(builtNodes);
    setEdges(builtEdges);
  }, [
    snapshot,
    processes,
    resources,
    result?.logs,
    selectedNodeId,
    cycleNodes,
    cycleEdges,
    unorderedPlan,
    setNodes,
    setEdges,
  ]);

  const frameGraph = React.useCallback(
    (duration = 200) => {
      userMovedViewportRef.current = false;
      fitView({ padding: 0.14, maxZoom: 1.05, duration });
    },
    [fitView]
  );

  // Refit view when topology changes (new preset / added or removed nodes / preview<->sim)
  const topologyKey = `${processes.map((p) => p.id).join(",")}|${resources.map((r) => r.id).join(",")}|${isPreview ? "prev" : "sim"}`;
  React.useEffect(() => {
    userMovedViewportRef.current = false;
    const raf = window.requestAnimationFrame(() => frameGraph(180));
    const timer = window.setTimeout(() => {
      if (!userMovedViewportRef.current) frameGraph(0);
    }, 140);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [topologyKey, frameGraph]);

  // Reframe on container resize only if the user hasn't manually moved/zoomed the viewport
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      if (userMovedViewportRef.current) return;
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        if (!userMovedViewportRef.current) frameGraph(0);
      });
    });
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [frameGraph]);

  return (
    <div className={cn("flex-1 min-h-0 flex flex-col w-full h-full", className)}>
      {/* Dedicated Slim Legend & Status Strip (never overlaps nodes!) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b bg-slate-50/90 text-[11px] flex-shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
            Process
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="w-2.5 h-2.5 rounded-[3px] bg-emerald-600" />
            Resource
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-emerald-600 rounded-full inline-block" />
            Hold
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 border-t-2 border-dashed border-amber-600 inline-block" />
            Wait
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3.5 h-0.5 bg-red-600 rounded-full inline-block" />
            Cycle
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isStreaming ? (
            <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10.5px] font-mono font-medium animate-pulse">
              LIVE STREAM · Tick {snapshot?.tick ?? 0}
            </span>
          ) : isPreview ? (
            <span className="px-2 py-0.5 rounded-full bg-white border text-slate-500 text-[10.5px] font-medium">
              Preview · Drag &amp; zoom
            </span>
          ) : !isPlaying ? (
            <span className="hidden sm:inline px-2 py-0.5 rounded-full bg-white border text-slate-500 text-[10.5px] font-medium">
              Paused · Drag &amp; zoom
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => frameGraph(240)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-white hover:bg-slate-100 text-slate-600 text-[11px] font-medium transition-colors"
            title="Fit graph to view"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Fit</span>
          </button>
        </div>
      </div>

      {/* Deadlock Alert Banner (compact, directly visible at top when active) */}
      {cyclePaths.length > 0 && (
        <div
          role="alert"
          className="flex items-center justify-center gap-2 bg-red-600 text-white px-3 py-1.5 text-xs border-b border-red-700 flex-shrink-0"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="font-bold tracking-wide">DEADLOCK</span>
          <span className="font-mono opacity-95 truncate">
            {cyclePaths.map((p) => p.join(" → ")).join(" | ")}
          </span>
        </div>
      )}

      {/* Unobstructed Interactive Canvas */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-[320px] lg:min-h-0 w-full cursor-grab active:cursor-grabbing bg-[radial-gradient(ellipse_at_top,_rgba(239,246,255,0.65),_rgba(248,250,252,0.95)_60%)] overflow-hidden"
      >
        {/* SVG Marker Definitions for Directional RAG Arrows */}
        <svg className="absolute w-0 h-0 pointer-events-none" aria-hidden="true">
          <defs>
            <marker
              id="rag-arrow-request"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#d97706" />
            </marker>
            <marker
              id="rag-arrow-hold"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#059669" />
            </marker>
            <marker
              id="rag-arrow-cycle"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="8"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#dc2626" />
            </marker>
            <marker
              id="rag-arrow-preview"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#94a3b8" />
            </marker>
          </defs>
        </svg>

        {processes.length === 0 && resources.length === 0 ? (
          <div className="flex h-full items-center justify-center p-8 text-center text-muted-foreground">
            <div>
              <Cpu className="h-9 w-9 mx-auto mb-2.5 opacity-35" />
              <p className="text-sm font-medium text-foreground">No processes or resources configured</p>
              <p className="text-xs mt-1">
                Load a preset or add processes and resources to build the graph.
              </p>
            </div>
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStop={(_e, node) => {
              userPositionsRef.current.set(node.id, { x: node.position.x, y: node.position.y });
            }}
            onMoveStart={(event) => {
              if (event) userMovedViewportRef.current = true;
            }}
            onNodeClick={(_e, node) =>
              setSelectedNodeId(selectedNodeId === node.id ? undefined : node.id)
            }
            onPaneClick={() => setSelectedNodeId(undefined)}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            nodesDraggable={!isPlaying}
            panOnDrag
            zoomOnScroll
            zoomOnPinch
            zoomOnDoubleClick
            fitView
            fitViewOptions={{ padding: 0.14, maxZoom: 1.05 }}
            minZoom={0.2}
            maxZoom={2.5}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} color="#cbd5e1" gap={20} size={1.15} />
            <Controls showInteractive={false} showZoom showFitView position="bottom-left" />
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

export function SimulatorCanvas({ className }: SimulatorCanvasProps) {
  return (
    <ReactFlowProvider>
      <SimulatorCanvasInner className={className} />
    </ReactFlowProvider>
  );
}
