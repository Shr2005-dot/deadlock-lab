"""WebSocket endpoint streaming a simulation tick-by-tick.

Protocol (JSON messages over ``/api/ws/simulate``):

1. Client connects and sends one ``SimulationConfig`` JSON object.
2. Server replies with one message per tick snapshot:
   ``{"type": "snapshot", "snapshot": {...}, "logs": [...]}`` paced so
   each tick is visually observable in the UI.
3. Server finishes with
   ``{"type": "complete", "result": {...}, "metrics": {...}}`` and closes.
4. Invalid configs get ``{"type": "error", "detail": "..."}`` and a
   ``1008`` close.

The engine itself is run-to-completion synchronously; streaming replays
its per-tick snapshots and matching tick events as they are sent, which
keeps ordering and determinism identical to the REST ``/simulate`` response.
"""

import asyncio
from collections import defaultdict

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from app.engine import SimulationEngine
from app.metrics import compute_metrics
from app.models import SimulationConfig

router = APIRouter()

# Target wall-clock budget for replaying snapshots (seconds).
_STREAM_BUDGET_SECONDS = 4.0
_MIN_TICK_DELAY = 0.04
_MAX_TICK_DELAY = 0.45


@router.websocket("/ws/simulate")
async def ws_simulate(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        raw = await websocket.receive_json()
    except WebSocketDisconnect:
        return
    except Exception:
        await websocket.send_json({"type": "error", "detail": "invalid JSON payload"})
        await websocket.close(code=1008)
        return

    try:
        config = SimulationConfig.model_validate(raw)
    except ValidationError as exc:
        await websocket.send_json(
            {"type": "error", "detail": "invalid simulation config: " + str(exc)}
        )
        await websocket.close(code=1008)
        return

    engine = SimulationEngine(config)
    result = engine.run()
    metrics = compute_metrics(result)

    logs_by_tick: dict[int, list[dict]] = defaultdict(list)
    for entry in result.logs:
        logs_by_tick[entry.tick].append(entry.model_dump(mode="json"))

    snapshots = result.snapshots
    delay = 0.0
    if snapshots:
        raw_delay = _STREAM_BUDGET_SECONDS / len(snapshots)
        delay = max(_MIN_TICK_DELAY, min(_MAX_TICK_DELAY, raw_delay))

    try:
        for snapshot in snapshots:
            await websocket.send_json(
                {
                    "type": "snapshot",
                    "snapshot": snapshot.model_dump(mode="json"),
                    "logs": logs_by_tick.get(snapshot.tick, []),
                }
            )
            if delay:
                await asyncio.sleep(delay)
        await websocket.send_json(
            {
                "type": "complete",
                "result": result.model_dump(mode="json"),
                "metrics": metrics,
            }
        )
        await websocket.close()
    except WebSocketDisconnect:
        return
