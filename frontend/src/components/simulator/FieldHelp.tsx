import * as React from "react";
import { createPortal } from "react-dom";

const descriptions = {
  resources: "A resource is something a process needs, such as a printer. The count shows resource types, each with its own copies.",
  processes: "A process is a job that follows a list of resource requests. Ready processes make requests in list order each tick.",
  resourceId: "The unique code for this resource. Steps, graph nodes and event logs use it to identify the same resource.",
  resourceName: "A readable name for the resource, such as Printer. Choose it in a process?s request plan.",
  instances: "Instances are usable copies of one resource. With 2 copies, two processes can use it at once. A third request must follow the conflict rule.",
  order: "The resource?s rank. Under ascending order rules, a process can request only a higher rank than any resource it already holds.",
  processId: "The unique code that identifies this process in the graph, event log and status panel.",
  processName: "A readable name for the job, such as Print report. Changing the name keeps its ID and plan.",
  priority: "Higher numbers mean higher priority. Resource Preemption can take a copy from a lower-priority holder. An algorithm override takes precedence.",
  timestamp: "A smaller timestamp means an older process. Wait-Die and Wound-Wait use age to resolve conflicts. This value stays the same after a restart.",
  arrival: "The first simulation tick when this process can request a resource. Enter 0 to start immediately or 3 to start at tick 3.",
  plan: "The steps run from top to bottom. Each step requests one resource and holds it for the chosen duration. Use the arrows to change the order.",
  stepResource: "Choose the resource this step needs. The process requests one instance when it reaches this step.",
  hold: "t means ticks, the simulation?s units of time. A hold of 3t uses one instance for 3 ticks unless interrupted. Waiting time is separate.",
  tick: "t is the simulation tick when the event occurs. Time starts at 0. Several events can happen in one tick.",
  allocation: "The first number counts copies in use. The second is the total. For example, 1/3 means two copies are still free.",
  waiting: "The number of processes waiting for this resource.",
  status: "The process?s state at this tick. Holding means it has a resource. Waiting means its request is queued. Aborted means it must restart.",
  holds: "The process currently has a copy of this resource.",
  waitsFor: "The process has requested this resource and is waiting for the algorithm to grant it.",
  aborts: "How many times the process was forced to stop and retry up to this tick.",
  waits: "How many times a request entered a wait queue, regardless of the time spent there.",
  done: "The tick when this process finished all steps. A dash means it has not finished yet.",
  restarts: "How many times the process has restarted after an abort.",
};

type Topic = keyof typeof descriptions;
export const helpFor = (topic: Topic) => ({
  "data-help": topic,
  "aria-describedby": "help-" + topic,
});

function targetOf(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>("[data-help]") : null;
}

export function FieldHelp({ children }: { children: React.ReactNode }) {
  const [anchor, setAnchor] = React.useState<HTMLElement | null>(null);
  const bubble = React.useRef<HTMLDivElement>(null);
  const hide = React.useCallback(() => setAnchor(null), []);

  React.useLayoutEffect(() => {
    if (!anchor || !bubble.current) return;
    const box = anchor.getBoundingClientRect();
    const tip = bubble.current;
    const left = box.left + (box.width - tip.offsetWidth) / 2;
    const above = box.top - tip.offsetHeight - 8;
    tip.style.left = Math.max(8, Math.min(left, window.innerWidth - tip.offsetWidth - 8)) + "px";
    tip.style.top = (above >= 8 ? above : box.bottom + 8) + "px";
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    window.addEventListener("keydown", dismiss);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("keydown", dismiss);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor, hide]);

  return (
    <div className="contents"
      onMouseOver={(event) => setAnchor(targetOf(event.target))}
      onMouseOut={(event) => {
        if (targetOf(event.target) !== targetOf(event.relatedTarget)) hide();
      }}
      onFocus={(event) => setAnchor(targetOf(event.target))}
      onBlur={hide}
      onClick={hide}
    >
      {children}
      {Object.entries(descriptions).map(([key, text]) => (
        <span key={key} id={"help-" + key} hidden>{text}</span>
      ))}
      {anchor && createPortal(
        <div ref={bubble} role="tooltip"
          className="fixed z-[100] pointer-events-none w-64 max-w-[calc(100vw-16px)] rounded-lg bg-slate-900 px-3 py-2 text-xs leading-relaxed text-white shadow-lg">
          {descriptions[anchor.dataset.help as Topic]}
        </div>,
        document.body
      )}
    </div>
  );
}
