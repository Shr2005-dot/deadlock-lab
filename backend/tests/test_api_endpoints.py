"""HTTPX tests for all FastAPI endpoints."""

import pytest
import httpx
from app.main import app


@pytest.fixture
async def async_client():
    """Create an async HTTPX client for testing."""
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


@pytest.mark.asyncio
async def test_get_algorithms_returns_all_nine(async_client):
    resp = await async_client.get("/api/algorithms")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 9
    names = {a["name"] for a in data}
    expected = {
        "wait_die", "wound_wait", "no_wait", "conservative_2pl",
        "hierarchical", "havenders", "timeout_based",
        "randomized_backoff", "resource_preemption",
    }
    assert names == expected


@pytest.mark.asyncio
async def test_get_algorithms_has_metadata_fields(async_client):
    resp = await async_client.get("/api/algorithms")
    assert resp.status_code == 200
    for entry in resp.json():
        assert "name" in entry
        assert "description" in entry
        assert "breaks_coffman_condition" in entry
        assert "parameters" in entry
        assert isinstance(entry["parameters"], list)


@pytest.mark.asyncio
async def test_get_algorithms_param_schema_types(async_client):
    resp = await async_client.get("/api/algorithms")
    assert resp.status_code == 200
    timeout_algo = next(a for a in resp.json() if a["name"] == "timeout_based")
    param_names = {p["name"] for p in timeout_algo["parameters"]}
    assert "timeout" in param_names
    for p in timeout_algo["parameters"]:
        assert "name" in p
        assert "type" in p
        assert p["type"] in ("int", "float", "bool", "str")


@pytest.mark.asyncio
async def test_post_simulate_returns_result_and_metrics(async_client):
    config = {
        "processes": [
            {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
            {"id": "p2", "name": "P2", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
        ],
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 0}],
        "algorithm": "wait_die",
        "max_ticks": 50,
        "seed": 42,
    }
    resp = await async_client.post("/api/simulate", json=config)
    assert resp.status_code == 200
    body = resp.json()
    assert "result" in body
    assert "metrics" in body

    result = body["result"]
    assert result["algorithm"] == "wait_die"
    assert result["total_ticks"] > 0
    assert result["stopped_reason"] == "completed"
    assert len(result["logs"]) > 0
    assert len(result["snapshots"]) == result["total_ticks"]
    assert "p1" in result["process_stats"]
    assert "p2" in result["process_stats"]

    metrics = body["metrics"]
    assert "total_aborts" in metrics
    assert "avg_waiting_time" in metrics
    assert "max_waiting_time" in metrics
    assert "throughput" in metrics
    assert "makespan" in metrics
    assert "starvation_count" in metrics
    assert "avg_restarts" in metrics
    assert "total_deadlocks" in metrics
    assert "total_events" in metrics


@pytest.mark.asyncio
async def test_post_simulate_with_seed_is_deterministic(async_client):
    config = {
        "processes": [
            {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
        ],
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 0}],
        "algorithm": "randomized_backoff",
        "max_ticks": 50,
        "seed": 42,
        "params": {"backoff_min": 1, "backoff_max": 5},
    }
    resp1 = await async_client.post("/api/simulate", json=config)
    resp2 = await async_client.post("/api/simulate", json=config)
    assert resp1.status_code == 200
    assert resp2.status_code == 200
    body1 = resp1.json()
    body2 = resp2.json()
    assert body1["result"]["total_ticks"] == body2["result"]["total_ticks"]
    assert body1["result"]["stopped_reason"] == body2["result"]["stopped_reason"]
    assert body1["metrics"]["total_aborts"] == body2["metrics"]["total_aborts"]


@pytest.mark.asyncio
async def test_post_compare_returns_metrics_table(async_client):
    config = {
        "processes": [
            {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
            {"id": "p2", "name": "P2", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
        ],
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 0}],
        "algorithms": ["wait_die", "wound_wait", "no_wait"],
        "max_ticks": 50,
        "seed": 42,
    }
    resp = await async_client.post("/api/compare", json=config)
    assert resp.status_code == 200
    body = resp.json()
    assert "algorithms" in body
    assert len(body["algorithms"]) == 3
    algo_names = {e["algorithm"] for e in body["algorithms"]}
    assert algo_names == {"wait_die", "wound_wait", "no_wait"}
    for entry in body["algorithms"]:
        assert "total_aborts" in entry
        assert "avg_waiting_time" in entry
        assert "max_waiting_time" in entry
        assert "throughput" in entry
        assert "makespan" in entry
        assert "starvation_count" in entry
        assert "avg_restarts" in entry
        assert "total_deadlocks" in entry
        assert "total_events" in entry
        assert "stopped_reason" in entry


@pytest.mark.asyncio
async def test_post_compare_requires_at_least_one_algorithm(async_client):
    config = {
        "processes": [
            {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
        ],
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 0}],
        "algorithms": [],
        "max_ticks": 50,
    }
    resp = await async_client.post("/api/compare", json=config)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_post_compare_too_many_algorithms(async_client):
    config = {
        "processes": [
            {"id": "p1", "name": "P1", "priority": 0, "timestamp": 0, "arrival_tick": 0,
             "plan": [{"resource_id": "r1", "hold_ticks": 2}]},
        ],
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 0}],
        "algorithms": ["wait_die"] * 10,
        "max_ticks": 50,
    }
    resp = await async_client.post("/api/compare", json=config)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_get_presets_returns_five(async_client):
    resp = await async_client.get("/api/presets")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 15
    names = {p["name"] for p in data}
    expected_scenarios = {
        "print_spooler_deadlock", "vfs_inode_journal_deadlock", "vm_swap_paging_deadlock",
        "network_socket_dma_contention", "rt_kernel_preemption_starvation",
        "assignment2_q22_preemption",
    }
    expected_algo_presets = {
        "wait_die_legacy_batch",
        "wound_wait_kernel_upgrade",
        "no_wait_fast_cache_reads",
        "conservative_2pl_atomic_tx",
        "hierarchical_ordered_locks",
        "havenders_hybrid_fs_ops",
        "timeout_based_rpc_lease",
        "randomized_backoff_bus_arbitration",
        "resource_preemption_realtime_qos",
    }
    assert expected_scenarios.issubset(names)
    assert expected_algo_presets.issubset(names)

    # Every one of the 9 algorithms has a dedicated recommended preset
    recommended = {p["recommended_algorithm"] for p in data if p.get("recommended_algorithm")}
    assert recommended == {
        "wait_die", "wound_wait", "no_wait", "conservative_2pl",
        "hierarchical", "havenders", "timeout_based", "randomized_backoff",
        "resource_preemption",
    }


@pytest.mark.asyncio
async def test_algorithm_tailored_presets_complete_without_deadlock(async_client):
    resp = await async_client.get("/api/presets")
    assert resp.status_code == 200
    algo_presets = [p for p in resp.json() if p.get("recommended_algorithm")]
    assert len(algo_presets) == 9
    for preset in algo_presets:
        sim_resp = await async_client.post(
            "/api/simulate",
            json={
                "processes": preset["processes"],
                "resources": preset["resources"],
                "algorithm": preset["recommended_algorithm"],
                "max_ticks": preset["default_max_ticks"],
                "seed": 42,
                "params": preset.get("recommended_params") or {},
            },
        )
        assert sim_resp.status_code == 200, preset["name"]
        body = sim_resp.json()
        assert body["result"]["stopped_reason"] == "completed", preset["name"]
        assert body["metrics"]["total_deadlocks"] == 0, preset["name"]


@pytest.mark.asyncio
async def test_get_presets_has_required_fields(async_client):
    resp = await async_client.get("/api/presets")
    assert resp.status_code == 200
    for p in resp.json():
        assert "name" in p
        assert "description" in p
        assert "processes" in p
        assert "resources" in p
        assert "default_max_ticks" in p
        # Verify processes and resources are populated
        assert isinstance(p["processes"], list)
        assert isinstance(p["resources"], list)
        assert len(p["processes"]) > 0
        assert len(p["resources"]) > 0


@pytest.mark.asyncio
async def test_post_simulate_missing_required_fields(async_client):
    config = {
        "processes": [],
        "resources": [],
        "max_ticks": 10,
    }
    resp = await async_client.post("/api/simulate", json=config)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_post_simulate_invalid_algorithm(async_client):
    config = {
        "processes": [],
        "resources": [],
        "algorithm": "nonexistent_algo",
        "max_ticks": 10,
    }
    resp = await async_client.post("/api/simulate", json=config)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_post_simulate_negative_max_ticks(async_client):
    config = {
        "processes": [],
        "resources": [],
        "algorithm": "wait_die",
        "max_ticks": 0,
    }
    resp = await async_client.post("/api/simulate", json=config)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_post_compare_missing_processes(async_client):
    config = {
        "resources": [{"id": "r1", "name": "R1", "instances": 1, "order": 0}],
        "algorithms": ["wait_die"],
    }
    resp = await async_client.post("/api/compare", json=config)
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_health_endpoint(async_client):
    resp = await async_client.get("/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "healthy"