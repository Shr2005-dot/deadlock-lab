import type { CompareEntry, LogEntry, RunMetrics, SimulationResult } from "../api/client";

/** Escape one CSV cell: quote when it contains comma, quote, or newline. */
export function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Serialise a simulation event log to CSV (one row per event). */
export function logsToCsv(logs: LogEntry[]): string {
  const header = "tick,type,process_id,resource_id,message";
  const rows = logs.map((l) =>
    [l.tick, l.type, l.process_id, l.resource_id ?? "", l.message].map(csvEscape).join(",")
  );
  return [header, ...rows].join("\n");
}

/** Serialise comparison results to CSV (one row per algorithm). */
export function compareToCsv(entries: CompareEntry[]): string {
  const keys: Array<keyof CompareEntry> = [
    "algorithm", "total_aborts", "avg_waiting_time", "max_waiting_time",
    "throughput", "makespan", "starvation_count", "avg_restarts",
    "total_deadlocks", "total_events", "stopped_reason",
  ];
  const header = keys.join(",");
  const rows = entries.map((e) => keys.map((k) => csvEscape(e[k])).join(","));
  return [header, ...rows].join("\n");
}

/** Trigger a browser download of generated text content. */
export function downloadTextFile(filename: string, content: string, mime = "text/csv"): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Build a minimal, printable HTML report for a finished run. */
export function buildReportHtml(result: SimulationResult, metrics?: RunMetrics): string {
  const metricRows = metrics
    ? Object.entries(metrics)
        .map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(String(v))}</td></tr>`)
        .join("")
    : "";
  const logRows = result.logs
    .map(
      (l) =>
        `<tr><td>${l.tick}</td><td>${escapeHtml(l.type)}</td><td>${escapeHtml(l.process_id)}</td>` +
        `<td>${escapeHtml(l.resource_id ?? "")}</td><td>${escapeHtml(l.message)}</td></tr>`
    )
    .join("");
  return [
    "<!doctype html><html><head><meta charset=\"utf-8\">",
    `<title>DeadlockLab report — ${escapeHtml(result.algorithm)}</title>`,
    "<style>body{font-family:sans-serif;margin:2rem}table{border-collapse:collapse;margin:1rem 0}" +
      "td,th{border:1px solid #999;padding:4px 8px;font-size:12px}</style></head><body>",
    `<h1>DeadlockLab simulation report</h1>`,
    `<p>Algorithm: <strong>${escapeHtml(result.algorithm)}</strong> · ` +
      `Stopped: ${escapeHtml(result.stopped_reason)} · Ticks: ${result.total_ticks} · ` +
      `Events: ${result.total_events} · Deadlocks: ${result.total_deadlocks}</p>`,
    metrics ? `<h2>Metrics</h2><table>${metricRows}</table>` : "",
    `<h2>Event log (${result.logs.length})</h2><table><thead><tr><th>Tick</th><th>Type</th>` +
      `<th>Process</th><th>Resource</th><th>Message</th></tr></thead><tbody>${logRows}</tbody></table>`,
    "</body></html>",
  ].join("");
}

/**
 * Open the printable report and invoke the browser print dialog, where
 * the user can save it as PDF ("Save as PDF" destination). Returns false
 * when the popup was blocked so callers can surface a hint instead.
 */
export function printReport(result: SimulationResult, metrics?: RunMetrics): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.write(buildReportHtml(result, metrics));
  win.document.close();
  win.focus();
  win.print();
  return true;
}
