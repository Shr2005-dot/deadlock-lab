#!/usr/bin/env bash
# Start both DeadlockLab servers (backend :8000 + frontend :5173).
# Prerequisites: Python deps installed (backend/requirements.txt) and
# frontend node_modules installed (`npm --prefix frontend install`).
# Override the interpreter with PYTHON=... (e.g. PYTHON=python3).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PYTHON_BIN="${PYTHON:-python}"

command -v "$PYTHON_BIN" >/dev/null 2>&1 || { echo "error: '$PYTHON_BIN' not found — install Python 3.11+ or set PYTHON=..."; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "error: npm not found — install Node 18+"; exit 1; }

BACK_PID=""
FRONT_PID=""
cleanup() {
  echo
  echo "Stopping servers…"
  [ -n "$BACK_PID" ] && kill "$BACK_PID" 2>/dev/null
  [ -n "$FRONT_PID" ] && kill "$FRONT_PID" 2>/dev/null
  wait 2>/dev/null
  exit 0
}
trap cleanup INT TERM EXIT

echo "Starting backend  -> http://localhost:8000  (uvicorn, reload)"
(cd "$ROOT/backend" && "$PYTHON_BIN" -m uvicorn app.main:app --reload --port 8000) &
BACK_PID=$!

echo "Starting frontend -> http://localhost:5173  (vite dev)"
(cd "$ROOT/frontend" && npm run dev) &
FRONT_PID=$!

echo "Both servers starting. Ctrl+C to stop."
wait
