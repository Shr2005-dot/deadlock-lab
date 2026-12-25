# DeadlockLab

An interactive, web-based laboratory for studying **deadlock prevention algorithms**. Build or load resource-allocation workloads, run any of nine classic prevention strategies tick-by-tick on a live resource-allocation graph, race all nine against each other on the same workload, and learn *why* each strategy works through the Coffman conditions it breaks.

![Simulator](docs/screenshots/simulator.png)

> Screenshot: the Simulator view running the default Wait-Die workload (`p1`, `p2` contending on `r1`). See [Screenshots](#screenshots) for Compare, Parameters, and Learn captures.

## Features

- **Simulator** — editable processes/resources/plans, nine algorithms with per-algorithm parameters, React Flow resource-allocation graph, playback controls (play/pause, step, scrub, speed), per-process status table, and a filterable event log.
- **Stream live** — optionally stream a run tick-by-tick over WebSocket (`/api/ws/simulate`) instead of the one-shot REST call, with a live tick counter.
- **Compare** — multi-select algorithms (default: all 9), pick a preset workload, run them head-to-head: Recharts bar charts (aborts, avg waiting time, throughput, starvation), a radar overview, a sortable metrics table, and an auto-generated *"Best algorithm for this workload"* card with a one-line, tie-aware reason.
- **Parameters** — empirically tests parameter combinations across all 9 algorithms for the active workload (`POST /api/optimize-params`), highlights the top pick, lets you filter between tunable and structural algorithms, and applies recommended settings with one click (*Apply & Simulate*).
- **Learn** — visual guide to reading the RAG (safe state vs circular wait, deadlock/livelock/starvation), the four Coffman conditions with condition filtering, and a card per algorithm (rule, which condition it breaks, pros/cons, worked example) with a mini animation each.
- **Save run history** — persist any finished Simulator run to SQLite (`Save run` button) via `/api/history`.
- **Export** — event log as CSV, comparison results as CSV, and a printable PDF report (browser print dialog → "Save as PDF").
- **Keyboard** — `Space` toggles play/pause in the Simulator (ignored while typing in form fields).
- **Robustness** — loading skeletons for presets/algorithms/comparisons, and error boundaries around each view and the canvas so a render crash degrades to a recoverable card instead of a blank page.

## Quick start (both servers)

Prerequisites: Python 3.11+, Node 18+. Install dependencies once (below), then pick one:

```bash
# POSIX / Git Bash / WSL
./run_all.sh

# Windows PowerShell
.\run_all.ps1

# npm (from repo root; installs `concurrently` once)
npm install
npm run dev
```

Then open:

- Frontend: <http://localhost:5173>
- Backend: <http://localhost:8000> (`/health`, `/docs` for FastAPI's interactive API docs)

## Setup (manual)

### Backend

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    |    POSIX: source .venv/bin/activate
pip install -r requirements.txt
# Optional — install test & coverage dependencies
pip install -r requirements-dev.txt
uvicorn app.main:app --reload        # http://localhost:8000
```

### Frontend

```bash
cd frontend
npm install
npm run dev                          # http://localhost:5173, proxies /api to :8000
```

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEADLOCKLAB_DB_URL` | `sqlite:///./deadlocklab.db` | SQLAlchemy URL for run history (tests point this at a temp file). |
| `PYTHON` | `python` | Interpreter used by `run_all.sh` / `run_all.ps1`. |

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + Vite, :5173)"]
        UI["Simulator / Compare / Parameters / Learn"]
        Store["Zustand store<br/>(config, playback, results)"]
        RF["React Flow canvas<br/>+ Recharts"]
        UI --- Store
        Store --- RF
    end

    subgraph Backend["FastAPI backend (:8000)"]
        API["REST routers<br/>/simulate /compare /presets /algorithms"]
        WS["WebSocket<br/>/ws/simulate"]
        Hist["History router<br/>/history (CRUD)"]
        Engine["SimulationEngine<br/>tick loop, timeouts,<br/>deadlock + livelock detection"]
        Algo["9 algorithm modules<br/>on_request decisions"]
        RAG["NetworkX RAG<br/>cycle detection"]
        Metrics["Metrics<br/>(NumPy/Pandas)"]
        DB[("SQLite<br/>deadlocklab.db")]
        API --> Engine
        WS --> Engine
        Engine --> Algo
        Engine --> RAG
        API --> Metrics
        Engine --> Metrics
        Hist --> DB
    end

    UI -- "REST (proxied /api)" --> API
    UI -- "config → snapshots → result" --> WS
    UI -- "save / list runs" --> Hist
```

**Simulation model.** Processes arrive at their `arrival_tick` and execute a plan of `(resource, hold_ticks)` steps. Each request is adjudicated by the selected algorithm (`GRANT` / `WAIT` / `ABORT` / `PREEMPT(victim)`). Held resources count down and are released at hold expiry; aborted processes release everything and restart after a delay **keeping their original timestamp** (essential for Wait-Die/Wound-Wait). A resource-allocation-graph snapshot is recorded every tick; the run stops when every process finishes, a deadlock cycle is detected, no progress is made for `LIVELOCK_WINDOW` (20) ticks, or `max_ticks` is reached. Waiting-for-future-arrival ticks do *not* count as "no progress", so late arrivals never trip false livelock detection.

**Workload validation.** Structurally invalid workloads — duplicate process/resource ids, or plan steps referencing unknown resources — are rejected with HTTP 422 at the API boundary instead of crashing the engine. An entirely empty workload is valid and completes immediately with zeroed metrics.

## The nine algorithms

Deadlock needs all four Coffman conditions at once — **Mutual Exclusion**, **Hold and Wait**, **No Preemption**, **Circular Wait**. Each strategy below breaks at least one, which is sufficient to guarantee prevention. (The Learn page visualises these with animations and worked examples.)

| Algorithm | Rule | Breaks | Trade-off |
| --- | --- | --- | --- |
| **Wait-Die** | Older (lower timestamp) processes wait; younger processes abort ("die") and retry with the same timestamp. | Hold and Wait | Simple, starvation-free for old processes, but young processes may abort repeatedly. |
| **Wound-Wait** | Older processes *wound* (preempt/abort) younger holders; younger processes wait. | Hold and Wait | Oldest work never waits, fewer aborts for high-priority work; preemption churn for the young. |
| **No-Wait** | Grant instantly or abort instantly — never wait. | Hold and Wait | Zero waiting time, trivially safe; highest abort/restart rate under contention. |
| **Conservative 2PL** | Acquire *all* planned resources atomically up front, or wait holding nothing. | Hold and Wait | Clean all-or-nothing semantics; poor utilisation when plans are large. |
| **Hierarchical (Locking Order)** | Resources carry a global order number; only strictly increasing requests are granted, others abort. | Circular Wait | Breaks cycles completely with one cheap check; requires a global order and forbids out-of-order re-acquisition. |
| **HaVenders** | Hybrid of three toggleable rules: request-all-at-once, release-on-deny, ascending order. | Hold and Wait / Circular Wait | Tunable mix of the above; behaviour depends on which toggles are enabled. |
| **Timeout-Based** | Waiting longer than `timeout` ticks ⇒ abort, release all, restart. | Hold and Wait | Bounds every wait, simple to reason about; spurious aborts if the timeout is too tight. |
| **Randomized Backoff** | On conflict, release everything and retry after a seeded random delay. | Hold and Wait | Spreads retries (deterministic per seed); luck-of-the-draw waiting times. |
| **Resource Preemption** | A higher-priority requester seizes the resource from a lower-priority holder; optional aging (`aging_threshold`) promotes long waiters. | No Preemption | Priority-faithful and responsive; needs sensible priorities and aging to avoid starving low-priority work. |

### Presets

`print_spooler_deadlock` (CUPS print daemon jobs deadlocked over printers and spool buffers), `vfs_inode_journal_deadlock` (five kernel workers acquiring VFS inode, dentry, and ext4 journal locks in a ring), `vm_swap_paging_deadlock` (four virtual memory tasks locking page tables, swap cache, NVMe DMA, and TLB bus in a circle), `network_socket_dma_contention` (six `httpd` workers competing for kernel socket buffers and the NIC TX ring), and `rt_kernel_preemption_starvation` (real-time IRQ and audio threads preempting a background disk indexer).

## Metrics

Per run: total aborts, average/max waiting time, throughput (finished ÷ ticks), makespan, starvation count (processes with >3 restarts), average restarts, deadlocks, and total events. The Compare page combines them into a weighted 0–100 composite (throughput 25, aborts 20, avg wait 15, deadlocks 15, makespan 10, starvation 10, restarts 5; incomplete runs penalised) and explains the winner in one sentence — including honest ties, which are common on low-contention workloads.

## API summary

| Endpoint | Description |
| --- | --- |
| `GET /api/algorithms` | The nine algorithms with descriptions, Coffman condition, and parameter schemas. |
| `GET /api/presets` | Preset workloads. |
| `POST /api/simulate` | Run one simulation → `{result, metrics}`. |
| `POST /api/compare` | Run several algorithms on one workload → per-algorithm entries (metrics + stopped reason). |
| `POST /api/optimize-params` | Empirically test and recommend parameters across all 9 algorithms for the active workload. |
| `POST /api/history` · `GET /api/history?limit=` · `GET/DELETE /api/history/{id}` | Save, list (newest first), fetch and delete runs in SQLite. Metrics are recomputed server-side if omitted. |
| `WS /api/ws/simulate` | Send a `SimulationConfig`; receive one `snapshot` message per tick, then a final `complete` message with result + metrics. Invalid configs get an `error` message and close code 1008. |

## Screenshots

Captured with headless Chrome (`1600×1000`) against the live dev servers:

| View | File | Preview |
| --- | --- | --- |
| Simulator | `docs/screenshots/simulator.png` | ![Simulator](docs/screenshots/simulator.png) |
| Compare | `docs/screenshots/compare.png` | ![Compare](docs/screenshots/compare.png) |
| Parameters | `docs/screenshots/parameters.png` | ![Parameters](docs/screenshots/parameters.png) |
| Learn | `docs/screenshots/learn.png` | ![Learn](docs/screenshots/learn.png) |

## Testing

```bash
# Backend — pytest (97 tests collected; install requirements-dev.txt first) + coverage
cd backend && python -m pytest tests -q --cov=app --cov-report=term-missing --cov-report=html

# Frontend — Vitest + Testing Library (9 test files, 69 tests: store actions,
# Compare/Learn/Simulator components, error boundary, keyboard shortcut, export helpers, API client)
cd frontend && npm test -- --run

# Or from the repo root
npm run test:backend
npm run test:backend:cov
npm run test:frontend
```

Backend coverage is **85%** overall (`app/metrics.py` and `app/routers/history.py` at 100%, `app/models.py` and `app/rag.py` at 99%). Note: 11 assertions in `tests/test_event_reasons.py` currently fail (`86 passed, 11 failed`) against the latest log wording. The edge-case suite (`tests/test_edge_cases.py`) pins the tricky behaviours: empty workloads, structural validation (unknown resources / duplicate ids → 422, not 500), equal timestamps (Wait-Die dies-and-retries, Wound-Wait waits), 1-instance vs multi-instance resources, repeated resources in one plan, and late arrivals not tripping livelock detection.

## Project structure

```
DeadLock Lab/
├── run_all.sh / run_all.ps1     # start both servers
├── package.json                 # root orchestration scripts (npm run dev, test:*)
├── docs/screenshots/            # README screenshots (simulator, compare, parameters, learn)
├── backend/
│   ├── pyproject.toml           # package metadata + FastAPI Cloud entrypoint (`app.main:app`)
│   ├── requirements.txt         # runtime dependencies
│   ├── requirements-dev.txt     # test/dev dependencies (pytest, pytest-cov, httpx)
│   ├── app/
│   │   ├── main.py              # FastAPI app + lifespan (history tables)
│   │   ├── engine.py            # tick engine, aborts/preemptions/restarts
│   │   ├── algorithms/          # the 9 strategies + base decision types
│   │   ├── rag.py               # NetworkX resource-allocation graph
│   │   ├── metrics.py           # per-run metrics + MetricsComparator
│   │   ├── models.py            # Pydantic schemas + workload validation
│   │   ├── db.py                # SQLAlchemy/SQLite history store
│   │   └── routers/             # simulate, history (REST), stream (WebSocket)
│   └── tests/                   # 97 pytest tests (algorithms, engine, API, edges, history, ws)
└── frontend/
    └── src/
        ├── pages/               # SimulatorPage, ComparePage, ParametersPage, LearnPage (+ tests)
        ├── components/          # layout (Header, Layout), simulator canvas & playback, ui primitives, ErrorBoundary
        ├── store/simStore.ts    # Zustand store: config, playback, runs
        ├── api/client.ts        # REST + history + WebSocket streaming client
        └── lib/                 # keyboard shortcuts, CSV/PDF export, tooltips, utils
```

## Tech stack

- **Backend:** Python, FastAPI, Pydantic v2, NetworkX, NumPy, Pandas, SQLAlchemy/SQLite, pytest (+ pytest-cov).
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS (shadcn-style primitives), Zustand (persisted), React Flow, Recharts, Framer Motion, Sonner, Vitest + Testing Library.

## Troubleshooting

- **"Could not load presets — is the backend running on :8000?"** — the frontend proxies `/api` to `localhost:8000`; start the backend (or use `run_all.*`).
- **Port already in use** — stop the other copy, or start the backend on another port and update `server.proxy` in `frontend/vite.config.ts`.
- **`deadlocklab.db` locked / stale** — it's a plain SQLite file in the backend working directory; delete it to reset history (tables are recreated on startup).
- **PDF export does nothing** — the report opens in a new tab; allow popups for `localhost:5173`, then choose "Save as PDF" in the print dialog.
