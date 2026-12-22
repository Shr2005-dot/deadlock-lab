/**
 * Centralized tooltip descriptions for all configuration options across the project.
 * Keys match the input/label identifiers used in SimulatorPage, ComparePage, etc.
 */

export const TOOLTIP_DESCRIPTIONS: Record<string, string> = {
  // Global / shared settings
  maxTicks: "Maximum number of simulation ticks before the run is forcibly stopped. Higher values allow longer simulations but take more time.",
  seed: "Random seed for reproducible runs. When set, algorithms that use randomness (e.g. Randomized Backoff) will produce the same sequence every time. Leave empty for a non-deterministic seed.",
  processes: "Number of processes in the workload. Each process has its own resource request plan.",
  resources: "Number of resource types available. Each resource can have multiple instances.",
  algorithm: "Deadlock prevention algorithm to use. Each breaks at least one of the four Coffman conditions.",
  // Compare page specific
  cmpMaxTicks: "Maximum ticks for the comparison run. All selected algorithms run under the same workload and tick limit.",
  cmpSeed: "Random seed used for all algorithms in the comparison. Ensures a fair, reproducible race between algorithms.",
  selectAlgorithms: "Choose which deadlock prevention algorithms to include in the comparison. By default all 9 are selected.",
  workloadPreset: "Pre-defined workload scenario (processes + resources). Loading a preset also applies it in the Simulator tab.",
  // Simulator algorithm parameters
  havender_request_all: "When enabled, the process verifies all planned resources are free before requesting any. If any resource is busy, it waits holding nothing — preventing hold-and-wait.",
  havender_release_on_deny: "When enabled, if a resource request is denied the process aborts immediately and releases everything it holds — preventing circular wait.",
  havender_ascending_order: "When enabled, resources must be requested in strictly increasing order of their resource ID — preventing circular wait.",
  timeout: "Number of ticks a process will wait for a busy resource before aborting, releasing everything, and restarting.",
  backoff_min: "Minimum random delay (in ticks) before retrying after a conflict. Lower values retry faster but may cause more collisions.",
  backoff_max: "Maximum random delay (in ticks) before retrying after a conflict. Higher values spread out retries but add latency.",
  aging_enabled: "When enabled, waiting processes gain +1 effective priority every tick after the aging threshold — preventing starvation of low-priority processes.",
  aging_threshold: "Number of ticks a process must wait before aging starts increasing its effective priority.",
  priorities: "Manual priority override per process. Higher value = higher priority. Used by Resource Preemption to decide which process gets preempted.",
  // Learn page
  mutual_exclusion: "At least one resource is held in a non-shareable mode — only one process can use it at a time.",
  hold_and_wait: "A process holds at least one resource while waiting to acquire another that is held by someone else.",
  no_preemption: "Resources cannot be forcibly taken away; a holder must finish and release them voluntarily.",
  circular_wait: "A cycle of processes where each waits for a resource held by the next, and the last waits for the first.",
};

export interface FieldRoleDescription {
  title: string;
  simulation: string;
  eventLog: string;
}

/** Hover descriptions for every Resource & Process field in the Workload section. */
export const WORKLOAD_FIELD_ROLES: Record<string, FieldRoleDescription> = {
  // Resources section
  resourcesSection: {
    title: "Resources Pool",
    simulation: "Shared locks, devices, or buffers that processes compete to acquire during execution. Each resource becomes a square node in the RAG.",
    eventLog: "Appears as the target resource ID (→ r1) in REQUEST, GRANT, WAIT, RELEASE, and PREEMPT log entries.",
  },
  resourceName: {
    title: "Resource Name",
    simulation: "Human-readable label shown inside the resource node on the Resource Allocation Graph and step dropdowns.",
    eventLog: "Used for clarity in the UI; the event log records the short resource ID alongside it.",
  },
  resourceId: {
    title: "Resource ID",
    simulation: "Unique identifier linking process request plans, hold edges, and request edges inside the engine.",
    eventLog: "Printed directly in every log row touching this resource (e.g. 'p1 → r1' and message text).",
  },
  instances: {
    title: "Instances (Capacity)",
    simulation: "How many processes can hold this resource at the exact same time. 1 = exclusive mutex; >1 = multi-instance pool (e.g. printers/buffers).",
    eventLog: "More instances turn potential WAIT/ABORT conflicts into GRANT events when spare slots remain free.",
  },
  order: {
    title: "Order (Lock Rank)",
    simulation: "Global lock-hierarchy number used by Hierarchical and HaVenders (Ascending Order) algorithms to prevent circular waits.",
    eventLog: "Requesting a resource with order ≤ max held order triggers an ABORT event with an 'order violation' message.",
  },
  // Processes section
  processesSection: {
    title: "Processes Queue",
    simulation: "Active tasks/threads that arrive, execute their resource request plan step by step, and eventually finish. Each becomes a circular node in the RAG.",
    eventLog: "Every simulation event is attributed to a process ID so you can trace its lifecycle from arrival to FINISH.",
  },
  processName: {
    title: "Process Name",
    simulation: "Human-readable label displayed on the RAG process node, Process Status panel, and accordion header.",
    eventLog: "Helps identify the process in the UI; event log rows print the compact process ID.",
  },
  processId: {
    title: "Process ID",
    simulation: "Unique key tracked across wait queues, hold maps, preemption checks, and cycle detection.",
    eventLog: "Shown as the bold actor tag on every REQUEST, GRANT, WAIT, ABORT, PREEMPT, RESTART, and FINISH entry.",
  },
  priority: {
    title: "Priority",
    simulation: "Privilege level used by Resource Preemption (higher number = higher priority). A higher-priority requester can seize a resource from a lower-priority holder.",
    eventLog: "When priority decides a conflict, the log records a PREEMPT event naming both requester and victim effective priorities.",
  },
  timestamp: {
    title: "Timestamp (Age)",
    simulation: "Logical arrival age used by Wait-Die and Wound-Wait (lower number = older process). Preserved across aborts so older processes never starve.",
    eventLog: "Drives whether a busy-resource conflict logs WAIT ('older waits'), ABORT ('younger dies'), or PREEMPT ('older wounds younger').",
  },
  arrival: {
    title: "Arrival Tick",
    simulation: "The simulation tick when this process enters the system and starts step 1 of its plan. 0 means present immediately at start.",
    eventLog: "No REQUEST/GRANT/WAIT events appear for this process until the log clock reaches t = arrival tick.",
  },
  requestPlan: {
    title: "Resource Request Plan",
    simulation: "Ordered sequence of resources this process requests one after another. Reordering steps changes lock order and can create or break cycles.",
    eventLog: "Generates sequential REQUEST → GRANT/WAIT → RELEASE events in this exact order before logging FINISH.",
  },
  stepResource: {
    title: "Step Resource",
    simulation: "Which resource the process attempts to lock during this step of its execution plan.",
    eventLog: "Determines the target resource ID shown in this step's REQUEST, GRANT, WAIT, and RELEASE log rows.",
  },
  holdTicks: {
    title: "t — Hold Ticks (Duration)",
    simulation: "Number of simulation ticks (t) the process holds this resource after it is granted before releasing it. Longer holds increase contention and waiting.",
    eventLog: "Controls how many ticks elapse between the GRANT event and its matching RELEASE event (and increases WAIT/TIMEOUT counts for rivals).",
  },
};

export function getTooltip(key: string): string {
  return TOOLTIP_DESCRIPTIONS[key] ?? "";
}