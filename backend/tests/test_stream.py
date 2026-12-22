"""WebSocket streaming endpoint tests."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

CONFIG = {
    "processes": [
        {"id": "p1", "name": "P1", "priority": 0, "timestamp": 1,
         "arrival_tick": 0, "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
        {"id": "p2", "name": "P2", "priority": 0, "timestamp": 2,
         "arrival_tick": 0, "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
    ],
    "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 1}],
    "algorithm": "wound_wait",
    "max_ticks": 100,
    "seed": 42,
    "params": {},
}


def test_ws_streams_snapshots_then_complete():
    with client.websocket_connect("/api/ws/simulate") as ws:
        ws.send_json(CONFIG)
        snapshots = []
        complete = None
        while True:
            msg = ws.receive_json()
            if msg["type"] == "snapshot":
                snapshots.append(msg["snapshot"])
            elif msg["type"] == "complete":
                complete = msg
                break
            else:  # pragma: no cover - defensive
                raise AssertionError(f"unexpected message {msg}")

    assert snapshots, "expected at least one streamed snapshot"
    ticks = [s["tick"] for s in snapshots]
    assert ticks == sorted(ticks)
    assert complete is not None
    assert complete["result"]["stopped_reason"] == "completed"
    assert complete["result"]["total_ticks"] == len(snapshots)
    assert complete["metrics"]["throughput"] > 0


def test_ws_rejects_invalid_config_with_error_message():
    bad = dict(CONFIG, processes=[
        {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0,
         "arrival_tick": 0, "plan": [{"resource_id": "ghost", "hold_ticks": 1}]}
    ])
    with client.websocket_connect("/api/ws/simulate") as ws:
        ws.send_json(bad)
        msg = ws.receive_json()
        assert msg["type"] == "error"
        assert "invalid simulation config" in msg["detail"]
