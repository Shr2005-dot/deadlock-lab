"""Resource Allocation Graph (RAG) using NetworkX DiGraph.

Nodes: processes and resources.
Edges:
  - request edge:  P -> R  (process P waiting for resource R)
  - assignment/hold edge: R -> P (resource R held by process P)
  - wait-for edge: P1 -> P2 (derived; P1 waits for a resource held by P2)

Provides cycle detection (deadlock) and conversion to React Flow JSON.
"""

from typing import Optional

import networkx as nx


class ResourceAllocationGraph:
    """A directed resource allocation graph with cycle detection."""

    def __init__(self) -> None:
        self.graph: nx.DiGraph = nx.DiGraph()

    def add_process(self, process_id: str) -> None:
        """Add a process node to the graph."""
        self.graph.add_node(process_id, type="process")

    def add_resource(self, resource_id: str, instances: int = 1) -> None:
        """Add a resource node to the graph."""
        self.graph.add_node(resource_id, type="resource", instances=instances)

    def add_request_edge(self, process_id: str, resource_id: str) -> None:
        """Add a request edge: process -> resource."""
        self.graph.add_edge(process_id, resource_id, type="request")

    def add_assignment_edge(self, resource_id: str, process_id: str) -> None:
        """Add an assignment/hold edge: resource -> process."""
        self.graph.add_edge(resource_id, process_id, type="assignment")

    def remove_request_edge(self, process_id: str, resource_id: str) -> None:
        """Remove a request edge if it exists."""
        if self.graph.has_edge(process_id, resource_id):
            self.graph.remove_edge(process_id, resource_id)

    def remove_assignment_edge(self, resource_id: str, process_id: str) -> None:
        """Remove an assignment edge if it exists."""
        if self.graph.has_edge(resource_id, process_id):
            self.graph.remove_edge(resource_id, process_id)

    def detect_cycle(self) -> Optional[list[str]]:
        """Detect a cycle in the RAG. Returns the cycle node list or None."""
        try:
            cycle = nx.find_cycle(self.graph)
            return [u for u, _ in cycle] + [cycle[0][0]]
        except nx.NetworkXNoCycle:
            return None

    def has_cycle(self) -> bool:
        """Return True if the graph contains a cycle (deadlock)."""
        return self.detect_cycle() is not None

    @classmethod
    def build_rag(
        cls,
        processes: list[str],
        resources: list[str],
        holders: dict[str, dict[str, int]],
        waiters: dict[str, list[str]],
        resource_instances: Optional[dict[str, int]] = None,
    ) -> "ResourceAllocationGraph":
        """Build a RAG from current allocation state.

        Args:
            processes: list of process ids.
            resources: list of resource ids.
            holders: mapping resource_id -> {process_id: count}.
            waiters: mapping resource_id -> [process_id, ...].
            resource_instances: optional mapping resource_id -> instance
                count, recorded on resource nodes (1 by default).

        Returns:
            A populated :class:`ResourceAllocationGraph`.
        """
        rag = cls()
        for pid in processes:
            rag.add_process(pid)
        instances = resource_instances or {}
        for rid in resources:
            rag.add_resource(rid, instances.get(rid, 1))
        for rid, proc_holders in holders.items():
            for pid in proc_holders:
                rag.add_assignment_edge(rid, pid)
        for rid, proc_waiters in waiters.items():
            for pid in proc_waiters:
                rag.add_request_edge(pid, rid)
        return rag

    def build_wait_for_graph(self) -> nx.DiGraph:
        """Derive a wait-for graph from the RAG.

        If process P1 has a request edge to resource R, and R has an
        assignment edge to process P2, then P1 waits for P2 (edge P1 -> P2).

        Returns:
            A NetworkX DiGraph with process-to-process wait-for edges.
        """
        wfg = nx.DiGraph()
        for pid in self.graph.nodes:
            if self.graph.nodes[pid].get("type") == "process":
                wfg.add_node(pid)
        for src, dst, data in self.graph.edges(data=True):
            if data.get("type") == "request":
                # src is a process waiting for resource dst
                # Find who holds dst: assignment edges go dst -> holder
                for _, holder, hdata in self.graph.out_edges(dst, data=True):
                    if hdata.get("type") == "assignment":
                        wfg.add_edge(src, holder)
        return wfg

    def to_reactflow_json(self) -> dict:
        """Convert the RAG to React Flow node/edge format.

        Returns:
            A dict with ``nodes`` and ``edges`` lists suitable for @xyflow/react.
        """
        nodes: list[dict] = []
        for node_id, attr in self.graph.nodes(data=True):
            node_type = attr.get("type", "unknown")
            nodes.append(
                {
                    "id": node_id,
                    "type": node_type,
                    "position": {"x": 0, "y": 0},
                    "data": {
                        "label": node_id,
                        "node_type": node_type,
                        "instances": attr.get("instances"),
                    },
                }
            )

        edges: list[dict] = []
        for src, dst, data in self.graph.edges(data=True):
            edges.append(
                {
                    "id": f"{src}->{dst}",
                    "source": src,
                    "target": dst,
                    "animated": data.get("type") == "request",
                    "data": {"edge_type": data.get("type", "unknown")},
                }
            )

        return {"nodes": nodes, "edges": edges}


def detect_cycle(graph: nx.DiGraph) -> Optional[list[str]]:
    """Standalone cycle detection on a NetworkX DiGraph.

    Args:
        graph: A directed graph.

    Returns:
        A list of node ids forming the cycle (closed loop), or None if acyclic.
    """
    try:
        cycle = nx.find_cycle(graph)
        return [u for u, _ in cycle] + [cycle[0][0]]
    except nx.NetworkXNoCycle:
        return None