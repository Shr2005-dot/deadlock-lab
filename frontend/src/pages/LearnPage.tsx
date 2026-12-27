"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Separator } from "../components/ui/separator";
import {
  BookOpen,
  Brain,
  Zap,
  Shield,
  GitBranch,
  ChevronDown,
  Check,
  X,
  Lightbulb,
  Play,
  Code2,
  Filter,
  Timer,
  Shuffle,
  ArrowRight,
  Ban,
  Lock,
  Network,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useSimStore } from "../store/simStore";
import type { AlgorithmName } from "../api/client";

type ConditionId = "mutual_exclusion" | "hold_and_wait" | "no_preemption" | "circular_wait";

interface Algo {
  id: AlgorithmName;
  name: string;
  tagline: string;
  rule: string;
  analogy: string;
  steps: string[];
  breaks: ConditionId[];
  breaksLabel: string;
  pros: string[];
  cons: string[];
  example: string;
  useCase: string;
  note?: string;
  accent: string;
}

const COFFMAN: {
  id: ConditionId;
  name: string;
  icon: typeof Shield;
  simple: string;
  analogy: string;
  fix: string;
  color: string;
}[] = [
  {
    id: "mutual_exclusion",
    name: "Mutual Exclusion",
    icon: Shield,
    color: "#2563eb",
    simple: "Only one process can use a resource at a time.",
    analogy: "A single printer — two jobs can't print on the same sheet at the same time.",
    fix: "Share read-only access when safe, or queue exclusive jobs.",
  },
  {
    id: "hold_and_wait",
    name: "Hold and Wait",
    icon: Brain,
    color: "#d97706",
    simple: "A process keeps one lock while waiting for another.",
    analogy: "Holding the fork while waiting for someone to pass the knife.",
    fix: "Grab all needed locks at once, or release yours if a request is denied.",
  },
  {
    id: "no_preemption",
    name: "No Preemption",
    icon: Zap,
    color: "#ea580c",
    simple: "Locks can't be taken away — holders must finish and release them first.",
    analogy: "You can't take the car keys from someone who is still driving.",
    fix: "Allow higher-priority tasks to reclaim a lock (with safe rollback).",
  },
  {
    id: "circular_wait",
    name: "Circular Wait",
    icon: GitBranch,
    color: "#dc2626",
    simple: "A closed loop where each process waits for a resource held by the next.",
    analogy: "A waits for B, B waits for C, and C waits for A — nobody can move.",
    fix: "Force every process to request resources in strict order (1 → 2 → 3).",
  },
];

const conditionName = (id: ConditionId) => COFFMAN.find((c) => c.id === id)?.name ?? id;

const ALGORITHMS: Algo[] = [
  {
    id: "wait_die",
    name: "Wait-Die",
    tagline: "Older waits · Younger restarts",
    accent: "#2563eb",
    rule: "Each process gets a timestamp when it starts (smaller number = older). When a resource is busy: an older requester waits, while a younger requester aborts ('dies') and restarts later with its original timestamp.",
    analogy: "Like a polite line by ticket number: earlier tickets may wait for a table; later tickets leave and come back later without losing their original ticket.",
    steps: [
      "If the resource is free, grant it immediately.",
      "If busy and the requester is older (smaller timestamp), let it wait.",
      "If busy and the requester is younger (larger timestamp) or same age, abort it and retry later keeping the same timestamp.",
    ],
    breaks: ["hold_and_wait"],
    breaksLabel: "Hold and Wait",
    pros: [
      "Never forcibly aborts another running process",
      "Older tasks keep their original timestamp and never starve",
      "Simple non-preemptive age rule",
    ],
    cons: [
      "Younger tasks may abort and restart repeatedly under contention",
      "Restarts waste work already completed",
    ],
    example: "P1 (ts=1, older) holds R1. P2 (ts=5, younger) asks for R1 → P2 is younger, so it dies and retries later with ts=5.",
    useCase: "Batch jobs and databases where older transactions should finish undisturbed.",
    note: "Classic textbooks also note Wait-Die prevents cycles (Circular Wait) because waits only point from older tasks to younger ones, making a loop impossible.",
  },
  {
    id: "wound_wait",
    name: "Wound-Wait",
    tagline: "Older preempts · Younger waits",
    accent: "#7c3aed",
    rule: "The preemptive mirror of Wait-Die (smaller timestamp = older). When a resource is busy: an older requester preempts ('wounds') the younger holder so it aborts and restarts; a younger (or same-age) requester simply waits.",
    analogy: "A senior surgeon gets the operating room right away if a junior procedure is using it; a junior waits until the senior finishes.",
    steps: [
      "If the resource is free, grant it immediately.",
      "If busy and the requester is older than a holder, preempt ('wound') that younger holder so it restarts with its original timestamp.",
      "If busy and the requester is younger (or same age), let it wait.",
    ],
    breaks: ["hold_and_wait"],
    breaksLabel: "Hold and Wait",
    pros: [
      "Oldest processes never wait",
      "Often causes fewer repeated aborts than Wait-Die",
      "Predictable age-based fairness",
    ],
    cons: [
      "Wounded holders lose progress and have to restart",
      "Younger tasks may wait longer when older tasks keep arriving",
    ],
    example: "P1 (ts=1) requests R1 held by P2 (ts=5) → P1 wounds P2; P2 restarts and P1 moves forward.",
    useCase: "Systems where urgent or older tasks cannot afford to sit waiting behind newer work.",
    note: "Like Wait-Die, Wound-Wait mathematically prevents circular wait cycles because wait edges only ever point from younger tasks to older ones.",
  },
  {
    id: "no_wait",
    name: "No-Wait",
    tagline: "Free → take · Busy → abort",
    accent: "#dc2626",
    rule: "Never wait in a queue. If the requested resource is free, grant it right away; if it is busy, immediately abort, release all held locks, and restart after a short delay.",
    analogy: "Trying a coffee shop door — if every seat is full, you immediately leave and try again later instead of standing in line.",
    steps: [
      "If the resource is free, grant it immediately.",
      "If the resource is busy, abort immediately (no waiting).",
      "Release every held resource and retry later.",
    ],
    breaks: ["hold_and_wait"],
    breaksLabel: "Hold and Wait",
    pros: [
      "Impossible to deadlock because nothing ever waits",
      "Zero queue waiting time",
      "Simplest rule to implement and reason about",
    ],
    cons: [
      "High abort and restart rate under heavy contention",
      "Retries can waste CPU or cause livelock when many tasks collide",
    ],
    example: "P2 holds R2 and requests busy R1 → P2 aborts right away, freeing R2 so other tasks can make progress.",
    useCase: "Low-contention workloads with short hold times where conflicts are rare.",
  },
  {
    id: "conservative_2pl",
    name: "Conservative 2PL",
    tagline: "All locks upfront or nothing",
    accent: "#0891b2",
    rule: "Check every resource in a process's plan before it begins. Only start once the entire set is available — never hold half of your locks while waiting for the rest.",
    analogy: "Checking that all ingredients are on the counter before you start cooking — if one is missing, you wait empty-handed.",
    steps: [
      "Inspect the full list of resources the process will need.",
      "If all are free, acquire them together and run without mid-plan waits.",
      "If even one is busy, wait while holding zero resources.",
    ],
    breaks: ["hold_and_wait"],
    breaksLabel: "Hold and Wait",
    pros: [
      "Guaranteed deadlock-free",
      "No mid-run aborts or rollbacks",
      "Clean, predictable execution",
    ],
    cons: [
      "Must know every required resource in advance",
      "Lowers concurrency while tasks hold resources longer than strictly needed",
    ],
    example: "P1 needs both R1 and R2. If R2 is busy, P1 waits holding nothing until both R1 and R2 are free.",
    useCase: "Database transactions and batch jobs whose resource plans are known upfront.",
  },
  {
    id: "hierarchical",
    name: "Hierarchical Locking",
    tagline: "Strict ascending order",
    accent: "#16a34a",
    rule: "Assign every resource a fixed global rank (order number). A process may only request a resource whose number is strictly higher than the highest lock it already holds — never lower or equal.",
    analogy: "Climbing stairs numbered 1 → 2 → 3: if everyone only moves upward, nobody can walk in a circle.",
    steps: [
      "Compare the requested resource's order number against the highest order currently held.",
      "If strictly greater, grant it if free (or wait if busy).",
      "If lower or equal, reject it immediately as an order violation and abort.",
    ],
    breaks: ["circular_wait"],
    breaksLabel: "Circular Wait",
    pros: [
      "Mathematically prevents circular wait loops",
      "Only requires one fast number comparison per request",
      "No preemption needed when plans follow the global order",
    ],
    cons: [
      "Requires designing and maintaining a global lock order",
      "Out-of-order workflows must be rewritten to match the order",
    ],
    example: "Orders are R1 (#1), R2 (#2), R3 (#3). Requesting R2 while holding R3 violates the rule and aborts.",
    useCase: "Operating system kernels (file systems, virtual memory, and device drivers).",
  },
  {
    id: "havenders",
    name: "HaVenders",
    tagline: "3 toggleable safety rules",
    accent: "#ea580c",
    rule: "Named after J. W. Havender, this hybrid policy lets you toggle three classic deadlock-prevention rules: Request All upfront, Release on Deny, and Ascending Order.",
    analogy: "A configurable safety checklist — flip on the exact guardrails that fit your workload and observe the trade-offs.",
    steps: [
      "Ascending Order (optional): reject any request whose rank is ≤ your highest held lock.",
      "Request All (optional): when holding nothing, check that all planned locks are free first.",
      "Release on Deny (optional): abort and release held locks whenever a request would otherwise wait.",
    ],
    breaks: ["hold_and_wait", "circular_wait"],
    breaksLabel: "Hold and Wait / Circular Wait",
    pros: [
      "Flexible — turn individual rules on or off per workload",
      "Can break both Hold and Wait and Circular Wait",
      "Great for comparing how each rule changes aborts and waits",
    ],
    cons: [
      "Requires choosing the right rule combination",
      "Turning all rules on at once can reduce concurrency",
    ],
    example: "Enable Ascending Order + Release on Deny to prevent both circular loops and long blocked waits.",
    useCase: "Custom lock policies and learning how classic prevention rules interact.",
  },
  {
    id: "timeout_based",
    name: "Timeout-Based",
    tagline: "Wait limit → auto abort",
    accent: "#ca8a04",
    rule: "Give every waiting request a maximum wait timer (T ticks). If the wait reaches T ticks, the process aborts, drops all held locks, and retries later.",
    analogy: "Putting a timer on a parking spot wait — if nobody leaves after 5 minutes, you move on so you don't block the lane behind you.",
    steps: [
      "If the requested resource is free, grant it and clear any wait timer.",
      "If busy, wait and increment the process's wait counter each tick.",
      "Once wait ticks reach timeout T, abort, release held locks, and retry later.",
    ],
    breaks: ["hold_and_wait"],
    breaksLabel: "Hold and Wait",
    pros: [
      "Very easy to implement and reason about",
      "Requires no timestamps, priorities, or global lock ordering",
      "Bounds how long any task can stay blocked",
    ],
    cons: [
      "Too short triggers unnecessary aborts on normal waits",
      "Too long wastes time before breaking contention",
    ],
    example: "With timeout=5: P1 holds R2 and waits 5 ticks for busy R1 → its timer expires, so P1 aborts and frees R2 for others.",
    useCase: "Distributed locks, RPC calls, and lease-based microservices.",
    note: "In practice, timeouts break potential deadlocks dynamically rather than preventing every initial hold-and-wait state.",
  },
  {
    id: "randomized_backoff",
    name: "Randomized Backoff",
    tagline: "Random pause before retry",
    accent: "#db2777",
    rule: "On conflict, abort immediately, release every held lock, and wait a random delay between [min, max] ticks before retrying. Using a fixed Seed makes runs reproducible.",
    analogy: "When two people bump into each other in a hallway and step aside at the exact same moment, pausing for different random beats lets one pass cleanly.",
    steps: [
      "If the resource is free, grant it immediately.",
      "If busy, abort and drop all currently held resources.",
      "Pick a random delay in [backoff_min, backoff_max] ticks before retrying.",
    ],
    breaks: ["hold_and_wait"],
    breaksLabel: "Hold and Wait",
    pros: [
      "Reduces repeated collisions (livelock) after conflicts",
      "Simple and requires no global lock order",
      "Deterministic and repeatable when you set a Seed",
    ],
    cons: [
      "Adds unpredictable retry latency",
      "Backoff window [min, max] must be tuned to hold times",
    ],
    example: "P1 and P2 collide on R1. Random delays give P1 = 2t and P2 = 4t, so P1 retries first and finishes cleanly.",
    useCase: "Spinlocks, network packet retries, and contention-heavy loops.",
  },
  {
    id: "resource_preemption",
    name: "Resource Preemption",
    tagline: "Higher priority wins + aging",
    accent: "#0d9488",
    rule: "A higher-priority requester can reclaim a resource from a lower-priority holder (forcing the victim to roll back and restart). Optional aging increases a waiting task's priority over time so it won't starve.",
    analogy: "An ambulance gets right-of-way over regular traffic; aging ensures side-street cars still get a green light if they wait long enough.",
    steps: [
      "If the resource is free, grant it immediately.",
      "If busy and the requester has higher effective priority than a holder, preempt that holder.",
      "Otherwise wait; with aging enabled, effective priority rises by +1 per tick after the threshold.",
    ],
    breaks: ["no_preemption"],
    breaksLabel: "No Preemption",
    pros: [
      "Respects task urgency and real-time priorities",
      "Aging protects low-priority tasks from starving",
      "Responsive for high-priority kernel and I/O work",
    ],
    cons: [
      "Preempted tasks lose work and must restart",
      "Requires careful priority and aging-threshold tuning",
    ],
    example: "P_high (prio 10) preempts R1 from P_low (prio 1). With aging enabled, P_low's priority gradually climbs (+1/tick past threshold) so it eventually finishes.",
    useCase: "Real-time operating systems (RTOS) and hardware interrupt handlers.",
  },
];

/* ------------------------------------------------------------------ */
/* Clear Visual SVG: Safe RAG vs Deadlocked Cycle                     */
/* ------------------------------------------------------------------ */

function RagComparisonDiagram() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {/* Safe Graph */}
      <Card className="border-emerald-200/80 bg-emerald-50/30">
        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold text-emerald-900 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              Safe State (No Cycle)
            </CardTitle>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
              Finishes cleanly
            </span>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <svg viewBox="0 0 360 120" className="w-full h-28 bg-white rounded-lg border border-emerald-200/70" aria-label="Safe resource allocation graph diagram">
            <defs>
              <marker id="learn-arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#059669" />
              </marker>
              <marker id="learn-arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#d97706" />
              </marker>
            </defs>
            {/* R1 holds -> P1 */}
            <line x1="158" y1="60" x2="96" y2="60" stroke="#059669" strokeWidth="2.4" markerEnd="url(#learn-arrow-green)" />
            <text x="127" y="50" textAnchor="middle" fontSize="9.5" fill="#059669" fontWeight="600">holds</text>
            {/* P2 waits -> R1 */}
            <line x1="264" y1="60" x2="202" y2="60" stroke="#d97706" strokeWidth="2.2" strokeDasharray="5 4" markerEnd="url(#learn-arrow-amber)" />
            <text x="233" y="50" textAnchor="middle" fontSize="9.5" fill="#d97706" fontWeight="600">waits</text>
            {/* P1 */}
            <circle cx="68" cy="60" r="24" fill="#eff6ff" stroke="#2563eb" strokeWidth="2.2" />
            <text x="68" y="64" textAnchor="middle" fontSize="12" fontWeight="700" fill="#1d4ed8">P1</text>
            {/* R1 */}
            <rect x="158" y="38" width="44" height="44" rx="8" fill="#ecfdf5" stroke="#059669" strokeWidth="2.2" />
            <text x="180" y="64" textAnchor="middle" fontSize="12" fontWeight="700" fill="#047857">R1</text>
            {/* P2 */}
            <circle cx="292" cy="60" r="24" fill="#fffbeb" stroke="#d97706" strokeWidth="2.2" />
            <text x="292" y="64" textAnchor="middle" fontSize="12" fontWeight="700" fill="#b45309">P2</text>
          </svg>
          <p className="text-xs text-muted-foreground mt-2.5">
            <strong className="text-foreground">P1</strong> holds R1 and finishes soon, freeing <strong className="text-foreground">R1</strong> so <strong className="text-foreground">P2</strong> can run next.
          </p>
        </CardContent>
      </Card>

      {/* Deadlock Graph */}
      <Card className="border-red-200/80 bg-red-50/30">
        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold text-red-900 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              Deadlock (Circular Wait)
            </CardTitle>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-100 text-red-800">
              Stuck forever
            </span>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <svg viewBox="0 0 360 120" className="w-full h-28 bg-white rounded-lg border border-red-200/70" aria-label="Deadlocked cycle resource allocation graph diagram">
            <defs>
              <marker id="learn-arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#dc2626" />
              </marker>
            </defs>
            {/* Cycle ring highlight */}
            <rect x="86" y="24" width="188" height="72" rx="34" fill="none" stroke="rgba(220,38,38,0.12)" strokeWidth="10" />
            {/* P1 -> R2 (top wait) */}
            <line x1="108" y1="30" x2="250" y2="30" stroke="#dc2626" strokeWidth="2.4" markerEnd="url(#learn-arrow-red)" />
            <text x="180" y="21" textAnchor="middle" fontSize="9.5" fill="#dc2626" fontWeight="600">waits</text>
            {/* R2 -> P2 (right hold) */}
            <line x1="274" y1="50" x2="274" y2="68" stroke="#dc2626" strokeWidth="2.4" markerEnd="url(#learn-arrow-red)" />
            <text x="294" y="62" textAnchor="middle" fontSize="9" fill="#dc2626" fontWeight="600">holds</text>
            {/* P2 -> R1 (bottom wait) */}
            <line x1="250" y1="90" x2="112" y2="90" stroke="#dc2626" strokeWidth="2.4" markerEnd="url(#learn-arrow-red)" />
            <text x="180" y="106" textAnchor="middle" fontSize="9.5" fill="#dc2626" fontWeight="600">waits</text>
            {/* R1 -> P1 (left hold) */}
            <line x1="86" y1="70" x2="86" y2="54" stroke="#dc2626" strokeWidth="2.4" markerEnd="url(#learn-arrow-red)" />
            <text x="64" y="62" textAnchor="middle" fontSize="9" fill="#dc2626" fontWeight="600">holds</text>
            {/* P1 */}
            <circle cx="86" cy="30" r="20" fill="#fef2f2" stroke="#dc2626" strokeWidth="2.2" />
            <text x="86" y="34" textAnchor="middle" fontSize="11" fontWeight="700" fill="#b91c1c">P1</text>
            {/* R2 */}
            <rect x="256" y="12" width="36" height="36" rx="7" fill="#fef2f2" stroke="#dc2626" strokeWidth="2.2" />
            <text x="274" y="34" textAnchor="middle" fontSize="11" fontWeight="700" fill="#b91c1c">R2</text>
            {/* P2 */}
            <circle cx="274" cy="90" r="20" fill="#fef2f2" stroke="#dc2626" strokeWidth="2.2" />
            <text x="274" y="94" textAnchor="middle" fontSize="11" fontWeight="700" fill="#b91c1c">P2</text>
            {/* R1 */}
            <rect x="68" y="72" width="36" height="36" rx="7" fill="#fef2f2" stroke="#dc2626" strokeWidth="2.2" />
            <text x="86" y="94" textAnchor="middle" fontSize="11" fontWeight="700" fill="#b91c1c">R1</text>
          </svg>
          <p className="text-xs text-muted-foreground mt-2.5">
            <strong className="text-foreground">P1</strong> holds R1 and waits for R2; <strong className="text-foreground">P2</strong> holds R2 and waits for R1 — neither can ever move.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mini animations (clean, easy-to-read visual storyboards)           */
/* ------------------------------------------------------------------ */

function Proc({ label, sub, color }: { label: string; sub?: string; color: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className="flex h-10 w-10 items-center justify-center rounded-full border-2 text-[10px] font-bold font-mono bg-white shadow-sm"
        style={{ borderColor: color, background: `${color}12`, color }}
      >
        {label}
      </div>
      {sub && (
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-white/90 border border-slate-200/70 text-slate-700 whitespace-nowrap">
          {sub}
        </span>
      )}
    </div>
  );
}

function Res({ label, sub, filled, color = "#64748b" }: { label: string; sub?: string; filled?: boolean; color?: string }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className="flex h-10 w-10 items-center justify-center rounded-lg border-2 text-[10px] font-bold font-mono bg-white shadow-sm"
        style={{
          borderColor: filled ? color : "#94a3b8",
          background: filled ? `${color}16` : "#ffffff",
          color: filled ? color : "#475569",
        }}
      >
        {label}
      </div>
      {sub && <span className="text-[9.5px] font-mono text-slate-500">{sub}</span>}
    </div>
  );
}

const FlowArrow = ({ color = "#64748b" }: { color?: string }) => (
  <motion.span
    animate={{ x: [0, 3, 0], opacity: [0.6, 1, 0.6] }}
    transition={{ duration: 1.4, repeat: Infinity }}
    className="shrink-0"
  >
    <ArrowRight className="h-4 w-4" style={{ color }} />
  </motion.span>
);

function MiniAnimation({ id }: { id: AlgorithmName }) {
  const loop = { duration: 2.2, repeat: Infinity, repeatDelay: 0.35 } as const;
  const box =
    "flex h-[112px] items-center justify-center gap-2 sm:gap-3 rounded-xl border border-slate-200/80 bg-[radial-gradient(ellipse_at_top,_#f8fafc,_#f1f5f9)] px-2 sm:px-3 overflow-hidden";

  switch (id) {
    case "wait_die":
      return (
        <div className={box} aria-label="Older process waits; younger process aborts and retries">
          <div className="flex flex-col items-center gap-0.5">
            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">ts=1 (older)</span>
            <Proc label="P1" sub="Waits" color="#16a34a" />
          </div>
          <FlowArrow color="#16a34a" />
          <Res label="R1" sub="Busy" filled color="#16a34a" />
          <motion.span
            animate={{ x: [0, -3, 0], opacity: [0.6, 1, 0.6] }}
            transition={{ duration: 1.4, repeat: Infinity }}
            className="shrink-0"
          >
            <ArrowRight className="h-4 w-4 rotate-180" style={{ color: "#dc2626" }} />
          </motion.span>
          <motion.div
            className="flex flex-col items-center gap-0.5"
            animate={{ opacity: [1, 1, 0.35, 1] }}
            transition={loop}
          >
            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">ts=5 (younger)</span>
            <Proc label="P2" sub="Dies & retries" color="#dc2626" />
          </motion.div>
        </div>
      );
    case "wound_wait":
      return (
        <div className={box} aria-label="Older process wounds younger holder">
          <motion.div
            className="flex flex-col items-center gap-0.5"
            animate={{ x: [0, 6, 0] }}
            transition={loop}
          >
            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">ts=1 (older)</span>
            <Proc label="P1" sub="Wounds →" color="#7c3aed" />
          </motion.div>
          <FlowArrow color="#7c3aed" />
          <Res label="R1" sub="Reclaimed" filled color="#7c3aed" />
          <motion.div
            className="flex flex-col items-center gap-0.5"
            animate={{ opacity: [1, 0.35, 1] }}
            transition={loop}
          >
            <span className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">ts=5 (younger)</span>
            <Proc label="P2" sub="Restarts" color="#dc2626" />
          </motion.div>
        </div>
      );
    case "no_wait":
      return (
        <div className={box} aria-label="Busy resource triggers instant abort">
          <motion.div animate={{ x: [0, 4, -8, 0] }} transition={loop}>
            <Proc label="P1" sub="Abort now" color="#dc2626" />
          </motion.div>
          <Ban className="h-5 w-5 text-red-600 shrink-0" />
          <Res label="R1" sub="Busy" filled color="#dc2626" />
        </div>
      );
    case "conservative_2pl":
      return (
        <div className={box} aria-label="Acquire all resources at once">
          <Proc label="P1" sub="All at once" color="#0891b2" />
          <FlowArrow color="#0891b2" />
          <div className="flex gap-2">
            {["R1", "R2", "R3"].map((r, i) => (
              <motion.div
                key={r}
                animate={{ opacity: [0.4, 1, 1, 0.4] }}
                transition={{ duration: 2.2, repeat: Infinity, delay: i * 0.3 }}
              >
                <Res label={r} filled color="#0891b2" />
              </motion.div>
            ))}
          </div>
        </div>
      );
    case "hierarchical":
      return (
        <div className={box} aria-label="Requests must go in ascending order">
          <Proc label="P1" color="#16a34a" />
          {["1", "2", "3"].map((n, i) => (
            <React.Fragment key={n}>
              <FlowArrow color="#16a34a" />
              <motion.div
                animate={{ opacity: [0.45, 1, 0.45] }}
                transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.55 }}
              >
                <Res label={`R${n}`} sub={`#${n}`} filled color="#16a34a" />
              </motion.div>
            </React.Fragment>
          ))}
        </div>
      );
    case "havenders":
      return (
        <div className={box} aria-label="Three toggleable prevention rules">
          <Proc label="P1" color="#ea580c" />
          <div className="flex flex-col gap-1.5">
            {["Request All", "Release on Deny", "Ascending Order"].map((t, i) => (
              <motion.span
                key={t}
                animate={{ opacity: [0.45, 1, 0.45] }}
                transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.5 }}
                className="rounded-full bg-white border border-orange-300 px-2.5 py-0.5 text-[10px] font-medium text-orange-800 whitespace-nowrap shadow-sm"
              >
                {t}
              </motion.span>
            ))}
          </div>
        </div>
      );
    case "timeout_based":
      return (
        <div className={box} aria-label="Wait timer expires and triggers abort">
          <Proc label="P1" sub="Waits" color="#ca8a04" />
          <FlowArrow color="#ca8a04" />
          <Res label="R1" filled color="#ca8a04" />
          <div className="flex flex-col items-center gap-1 w-24">
            <Timer className="h-3.5 w-3.5 text-amber-600" />
            <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
              <motion.div
                className="h-full bg-amber-500 rounded-full"
                initial={{ width: "100%" }}
                animate={{ width: ["100%", "0%", "0%", "100%"] }}
                transition={{ duration: 2.5, repeat: Infinity, times: [0, 0.55, 0.8, 1] }}
              />
            </div>
            <span className="text-[9.5px] font-semibold text-red-600">Time up → abort</span>
          </div>
        </div>
      );
    case "randomized_backoff":
      return (
        <div className={box} aria-label="Back off randomly before retrying">
          <motion.div animate={{ x: [0, -6, 0] }} transition={loop}>
            <Proc label="P1" sub="Wait 2t" color="#db2777" />
          </motion.div>
          <Shuffle className="h-5 w-5 text-pink-600 shrink-0" />
          <motion.div animate={{ x: [0, 6, 0] }} transition={{ ...loop, delay: 0.25 }}>
            <Proc label="P2" sub="Wait 4t" color="#db2777" />
          </motion.div>
        </div>
      );
    case "resource_preemption":
      return (
        <div className={box} aria-label="Higher priority preempts lower priority">
          <motion.div animate={{ x: [0, 6, 0] }} transition={loop}>
            <Proc label="Hi" sub="prio 10" color="#0d9488" />
          </motion.div>
          <FlowArrow color="#0d9488" />
          <Res label="R1" filled color="#0d9488" />
          <motion.div animate={{ opacity: [1, 0.4, 1] }} transition={loop}>
            <Proc label="Lo" sub="prio 1" color="#dc2626" />
          </motion.div>
        </div>
      );
    default:
      return (
        <div className={box}>
          <Proc label="P" color="#64748b" />
        </div>
      );
  }
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export function LearnPage() {
  const { setAlgorithm, setView } = useSimStore();
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set(["wait_die"]));
  const [conditionFilter, setConditionFilter] = React.useState<ConditionId | null>(null);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const tryInSimulator = (id: AlgorithmName) => {
    setAlgorithm(id);
    setView("simulator");
  };

  const matching = conditionFilter ? ALGORITHMS.filter((a) => a.breaks.includes(conditionFilter)) : ALGORITHMS;

  return (
    <div className="space-y-7 pb-8">
      {/* Friendly, Concise Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-foreground">
            <BookOpen className="h-6 w-6 text-primary" />
            Learn Deadlock Prevention
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            A <strong className="text-foreground">deadlock</strong> happens when processes get stuck waiting for each other forever.
            Here&apos;s the simple visual guide to why it happens and how each of the 9 algorithms stops it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setView("parameters")} className="gap-1.5 bg-card">
            <SlidersHorizontal className="h-3.5 w-3.5" /> Best Parameters
          </Button>
          <Button size="sm" onClick={() => setView("simulator")} className="gap-1.5">
            <Play className="h-3.5 w-3.5" /> Open Simulator
          </Button>
        </div>
      </div>

      {/* Visual 1: Safe vs Deadlock Diagram */}
      <section aria-label="Safe state versus deadlock" className="space-y-3">
        <h2 className="text-base font-semibold flex items-center gap-2 text-foreground">
          <Network className="h-4 w-4 text-primary" />
          How to Read the Graph
        </h2>
        <RagComparisonDiagram />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground px-1">
          <span><strong className="text-foreground">Circle</strong> = Process</span>
          <span><strong className="text-foreground">Square</strong> = Resource</span>
          <span><strong className="text-emerald-700">Solid green arrow</strong> = holds (R → P)</span>
          <span><strong className="text-amber-700">Dashed amber arrow</strong> = waits for (P → R)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border bg-card p-3 flex items-start gap-2.5">
            <span className="h-3 w-3 rounded-full bg-red-500 mt-0.5 shrink-0" />
            <div>
              <strong className="text-foreground block">Deadlock</strong>
              <span className="text-muted-foreground">Everyone is blocked in a loop — 0 progress.</span>
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3 flex items-start gap-2.5">
            <span className="h-3 w-3 rounded-full bg-amber-500 mt-0.5 shrink-0" />
            <div>
              <strong className="text-foreground block">Livelock</strong>
              <span className="text-muted-foreground">Tasks keep retrying &amp; colliding with no finish.</span>
            </div>
          </div>
          <div className="rounded-lg border bg-card p-3 flex items-start gap-2.5">
            <span className="h-3 w-3 rounded-full bg-blue-500 mt-0.5 shrink-0" />
            <div>
              <strong className="text-foreground block">Starvation</strong>
              <span className="text-muted-foreground">One task keeps getting skipped over by others.</span>
            </div>
          </div>
        </div>
      </section>

      <Separator />

      {/* Visual 2: The Four Coffman Conditions */}
      <section aria-label="The four Coffman conditions">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2 text-foreground">
              <Lock className="h-4 w-4 text-primary" /> The Four Coffman Conditions
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Deadlock needs <strong>all 4</strong> to happen at once. Break just one to stay safe. Click a card to filter algorithms.
            </p>
          </div>
          {conditionFilter && (
            <Button variant="outline" size="sm" onClick={() => setConditionFilter(null)}>
              <Filter className="h-3.5 w-3.5 mr-1" /> Showing: {conditionName(conditionFilter)} — clear
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {COFFMAN.map((c, idx) => {
            const Icon = c.icon;
            const active = conditionFilter === c.id;
            const breakers = ALGORITHMS.filter((a) => a.breaks.includes(c.id)).length;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setConditionFilter(active ? null : c.id)}
                aria-pressed={active}
                className="text-left rounded-xl focus-visible:outline-none"
              >
                <Card
                  className={cn("h-full transition-all hover:shadow-md hover:-translate-y-0.5", active && "ring-2 shadow-sm")}
                  {...(active ? { style: { "--tw-ring-color": c.color } as React.CSSProperties } : {})}
                >
                  <CardHeader className="pb-2 pt-4 px-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-white shadow-sm"
                          style={{ background: c.color }}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-muted-foreground">0{idx + 1}</span>
                      </div>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                        {breakers} {breakers === 1 ? "algorithm breaks" : "algorithms break"} this
                      </span>
                    </div>
                    <CardTitle className="text-sm font-semibold pt-2">{c.name}</CardTitle>
                  </CardHeader>
                  <CardContent className="px-4 pb-4 space-y-2.5 text-xs">
                    <p className="text-slate-700 leading-relaxed font-medium">{c.simple}</p>
                    <div className="rounded-lg bg-muted/50 px-2.5 py-2 text-muted-foreground">
                      <span className="font-semibold text-foreground">Real-life: </span>
                      {c.analogy}
                    </div>
                    <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/70 px-2.5 py-1.5 text-emerald-900">
                      <span className="font-semibold">Fix: </span>
                      {c.fix}
                    </div>
                  </CardContent>
                </Card>
              </button>
            );
          })}
        </div>
      </section>

      <Separator />

      {/* Visual 3: The 9 Algorithms */}
      <section aria-label="Deadlock prevention algorithms">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2 text-foreground">
              <Code2 className="h-4 w-4 text-primary" /> The 9 Prevention Algorithms
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Each animated card shows the core idea at a glance. Expand any card for pros, cons, and an example.
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={() => setExpanded(new Set(ALGORITHMS.map((a) => a.id)))}>
              Expand all
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setExpanded(new Set())}>
              Collapse all
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
          {ALGORITHMS.map((algo) => {
            const isOpen = expanded.has(algo.id);
            const dimmed = conditionFilter !== null && !algo.breaks.includes(conditionFilter);
            return (
              <div key={algo.id} className={cn("transition-opacity", dimmed && "opacity-40")}>
                <Card
                  className={cn("overflow-hidden shadow-sm", conditionFilter && !dimmed && "ring-2")}
                  {...(conditionFilter && !dimmed ? { style: { "--tw-ring-color": algo.accent } as React.CSSProperties } : {})}
                >
                  <CardHeader className="pb-2.5 pt-4 px-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle className="text-base font-semibold flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: algo.accent }} />
                          {algo.name}
                          <span className="text-[11px] font-normal text-muted-foreground hidden sm:inline">
                            · {algo.tagline}
                          </span>
                        </CardTitle>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          <span className="text-[10.5px] font-medium text-muted-foreground">
                            Breaks:
                          </span>
                          {algo.breaks.map((b) => (
                            <span
                              key={b}
                              className="px-2 py-0.5 text-[10.5px] rounded-full font-medium text-white"
                              style={{ background: algo.accent }}
                            >
                              {conditionName(b)}
                            </span>
                          ))}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => toggle(algo.id)}
                        aria-expanded={isOpen}
                        aria-label={isOpen ? `Collapse ${algo.name}` : `Expand ${algo.name}`}
                        className="shrink-0 h-8 w-8"
                      >
                        <ChevronDown className={cn("h-4 w-4 transition-transform", isOpen && "rotate-180")} />
                      </Button>
                    </div>
                  </CardHeader>

                  <CardContent className="px-4 pb-3 space-y-2.5">
                    <MiniAnimation id={algo.id} />
                    <p className="text-xs text-slate-700 leading-relaxed">{algo.rule}</p>
                  </CardContent>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <CardContent className="px-4 pt-0 pb-4 space-y-3">
                          <Separator />

                          <div className="rounded-lg bg-blue-50/60 border border-blue-200/60 px-3 py-2 text-xs text-slate-700">
                            <strong className="text-blue-900">Think of it like: </strong>
                            {algo.analogy}
                          </div>

                          <div className="space-y-1">
                            <h4 className="font-semibold text-foreground text-xs">How it works (step by step)</h4>
                            <ol className="list-decimal list-inside space-y-1 text-xs text-muted-foreground leading-relaxed">
                              {algo.steps.map((step) => (
                                <li key={step}>{step}</li>
                              ))}
                            </ol>
                          </div>

                          <div className="grid sm:grid-cols-2 gap-3">
                            <div>
                              <h4 className="font-semibold text-emerald-700 mb-1 flex items-center gap-1 text-xs">
                                <Check className="h-3.5 w-3.5" /> Pros
                              </h4>
                              <ul className="space-y-1 text-xs text-muted-foreground">
                                {algo.pros.map((p) => (
                                  <li key={p} className="flex gap-1.5">
                                    <Check className="h-3 w-3 mt-0.5 shrink-0 text-emerald-600" />
                                    {p}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div>
                              <h4 className="font-semibold text-red-700 mb-1 flex items-center gap-1 text-xs">
                                <X className="h-3.5 w-3.5" /> Cons
                              </h4>
                              <ul className="space-y-1 text-xs text-muted-foreground">
                                {algo.cons.map((c) => (
                                  <li key={c} className="flex gap-1.5">
                                    <X className="h-3 w-3 mt-0.5 shrink-0 text-red-600" />
                                    {c}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          </div>

                          <div className="rounded-lg bg-muted/50 border px-3 py-2 text-xs">
                            <span className="font-semibold text-foreground inline-flex items-center gap-1">
                              <Lightbulb className="h-3.5 w-3.5 text-amber-500" /> Example:{" "}
                            </span>
                            <span className="text-muted-foreground">{algo.example}</span>
                          </div>

                          {algo.note && (
                            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 leading-relaxed">
                              <strong className="text-slate-800">Good to know: </strong>
                              {algo.note}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-muted-foreground">
                              <strong className="text-foreground">Best for:</strong> {algo.useCase}
                            </p>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => tryInSimulator(algo.id)}
                              className="gap-1.5 h-8"
                            >
                              <Play className="h-3 w-3" /> Try in Simulator
                            </Button>
                          </div>
                        </CardContent>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {!isOpen && (
                    <div className="px-4 pb-3">
                      <Button variant="ghost" size="sm" onClick={() => toggle(algo.id)} className="px-0 h-7 text-xs text-primary">
                        Pros, cons &amp; example <ChevronDown className="h-3.5 w-3.5 ml-1" />
                      </Button>
                    </div>
                  )}
                </Card>
              </div>
            );
          })}
        </div>

        {conditionFilter && (
          <p className="text-xs text-muted-foreground mt-3">
            Showing all 9 — the {matching.length} that break{" "}
            <strong className="text-foreground">{conditionName(conditionFilter)}</strong> are highlighted; others are
            dimmed.
          </p>
        )}
      </section>
    </div>
  );
}
