"""History endpoint tests against a throwaway SQLite database."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base, get_db
from app.main import app


@pytest.fixture()
def history_client(tmp_path):
    db_url = f"sqlite:///{tmp_path / 'test_history.db'}"
    test_engine = create_engine(db_url, connect_args={"check_same_thread": False})
    Base.metadata.create_all(test_engine)
    TestingSession = sessionmaker(bind=test_engine, autoflush=False)

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)
        test_engine.dispose()


def _run_payload():
    return {
        "config": {
            "processes": [
                {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0,
                 "arrival_tick": 0,
                 "plan": [{"resource_id": "r1", "hold_ticks": 2}]}
            ],
            "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 1}],
            "algorithm": "wait_die",
            "max_ticks": 100,
            "seed": 42,
            "params": {},
        }
    }


def _saved_run(history_client):
    """Run a real simulation via REST, then persist it to history."""
    payload = _run_payload()
    resp = history_client.post("/api/simulate", json=payload["config"])
    assert resp.status_code == 200
    body = resp.json()
    payload["result"] = body["result"]
    payload["metrics"] = body["metrics"]
    saved = history_client.post("/api/history", json=payload)
    assert saved.status_code == 201
    return saved.json()


def test_save_and_get_run_round_trip(history_client):
    entry = _saved_run(history_client)
    assert entry["id"] >= 1
    assert entry["algorithm"] == "wait_die"
    assert entry["metrics"]["total_events"] >= 0
    assert entry["result"]["logs"]

    fetched = history_client.get(f"/api/history/{entry['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["id"] == entry["id"]
    assert fetched.json()["config"]["algorithm"] == "wait_die"


def test_list_runs_newest_first_with_limit(history_client):
    first = _saved_run(history_client)
    second = _saved_run(history_client)
    listed = history_client.get("/api/history?limit=1")
    assert listed.status_code == 200
    rows = listed.json()
    assert len(rows) == 1
    assert rows[0]["id"] == second["id"]
    assert rows[0]["algorithm"] == "wait_die"
    assert "result" not in rows[0]  # summaries omit the heavy payload


def test_metrics_recomputed_when_omitted(history_client):
    payload = _run_payload()
    body = history_client.post("/api/simulate", json=payload["config"]).json()
    payload["result"] = body["result"]  # no metrics key on purpose
    saved = history_client.post("/api/history", json=payload)
    assert saved.status_code == 201
    assert saved.json()["metrics"] is not None


def test_get_missing_run_404(history_client):
    assert history_client.get("/api/history/9999").status_code == 404


def test_delete_run_then_404(history_client):
    entry = _saved_run(history_client)
    deleted = history_client.delete(f"/api/history/{entry['id']}")
    assert deleted.status_code == 200
    assert history_client.get(f"/api/history/{entry['id']}").status_code == 404
    assert history_client.delete(f"/api/history/{entry['id']}").status_code == 404
