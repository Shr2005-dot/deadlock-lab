"""Tests for the Resource Allocation Graph (RAG) module."""

import networkx as nx
import pytest

from app.rag import ResourceAllocationGraph, detect_cycle


def test_detect_cycle_circular_wait():
    """A 2-process circular wait must be detected as a cycle."""
    rag = ResourceAllocationGraph.build_rag(
        processes=["p1", "p2"],
        resources=["r1", "r2"],
        holders={"r1": {"p1": 1}, "r2": {"p2": 1}},
        waiters={"r1": ["p2"], "r2": ["p1"]},
    )
    cycle = detect_cycle(rag.graph)
    assert cycle is not None
    # The cycle should involve both processes and both resources
    assert "p1" in cycle
    assert "p2" in cycle
    assert "r1" in cycle
    assert "r2" in cycle


def test_detect_cycle_safe_state():
    """A safe state (no circular wait) must not be detected as a cycle."""
    rag = ResourceAllocationGraph.build_rag(
        processes=["p1", "p2"],
        resources=["r1", "r2"],
        holders={"r1": {"p1": 1}},
        waiters={"r2": ["p1"]},
    )
    cycle = detect_cycle(rag.graph)
    assert cycle is None
    assert not rag.has_cycle()


def test_build_wait_for_graph():
    """Wait-for graph should derive process->process edges from RAG."""
    rag = ResourceAllocationGraph.build_rag(
        processes=["p1", "p2"],
        resources=["r1"],
        holders={"r1": {"p2": 1}},
        waiters={"r1": ["p1"]},
    )
    wfg = rag.build_wait_for_graph()
    assert wfg.has_edge("p1", "p2")


def test_to_reactflow_json():
    """React Flow JSON should contain nodes and edges with correct types."""
    rag = ResourceAllocationGraph.build_rag(
        processes=["p1"],
        resources=["r1"],
        holders={"r1": {"p1": 1}},
        waiters={},
    )
    rf = rag.to_reactflow_json()
    assert "nodes" in rf
    assert "edges" in rf
    node_ids = {n["id"] for n in rf["nodes"]}
    assert node_ids == {"p1", "r1"}
    process_nodes = [n for n in rf["nodes"] if n["type"] == "process"]
    resource_nodes = [n for n in rf["nodes"] if n["type"] == "resource"]
    assert len(process_nodes) == 1
    assert len(resource_nodes) == 1
    edge_types = {e["data"]["edge_type"] for e in rf["edges"]}
    assert edge_types == {"assignment"}


def test_detect_cycle_empty_graph():
    """An empty graph should have no cycle."""
    g = nx.DiGraph()
    assert detect_cycle(g) is None


def test_detect_cycle_self_loop():
    """A self-loop should be detected as a cycle."""
    g = nx.DiGraph()
    g.add_edge("p1", "p1")
    cycle = detect_cycle(g)
    assert cycle is not None
    assert "p1" in cycle