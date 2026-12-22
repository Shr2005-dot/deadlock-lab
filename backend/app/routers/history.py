"""REST endpoints for saved-simulation history (SQLite via SQLAlchemy)."""

from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db import SimulationRunRecord, get_db
from app.metrics import compute_metrics
from app.models import (
    HistoryEntry,
    HistorySaveRequest,
    HistorySummary,
    RunMetrics,
    SimulationResult,
)

router = APIRouter()


def _to_summary(record: SimulationRunRecord) -> HistorySummary:
    metrics = None
    if record.metrics_json:
        metrics = RunMetrics(**record.metrics_json)
    return HistorySummary(
        id=record.id,
        created_at=record.created_at,
        algorithm=record.algorithm,
        stopped_reason=record.stopped_reason,
        total_ticks=record.total_ticks,
        total_events=record.total_events,
        total_deadlocks=record.total_deadlocks,
        metrics=metrics,
    )


def _to_entry(record: SimulationRunRecord) -> HistoryEntry:
    summary = _to_summary(record)
    return HistoryEntry(
        **summary.model_dump(),
        config=record.config_json or {},
        result=SimulationResult(**record.result_json),
    )


@router.post("/history", response_model=HistoryEntry, status_code=201)
async def save_run(
    payload: HistorySaveRequest, db: Session = Depends(get_db)
) -> HistoryEntry:
    """Persist one finished simulation run and return the stored entry."""
    metrics = payload.metrics
    if metrics is None:
        metrics = RunMetrics(**compute_metrics(payload.result))

    record = SimulationRunRecord(
        algorithm=payload.result.algorithm,
        stopped_reason=payload.result.stopped_reason,
        total_ticks=payload.result.total_ticks,
        total_events=payload.result.total_events,
        total_deadlocks=payload.result.total_deadlocks,
        metrics_json=metrics.model_dump(),
        config_json=payload.config.model_dump(mode="json"),
        result_json=payload.result.model_dump(mode="json"),
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return _to_entry(record)


@router.get("/history", response_model=List[HistorySummary])
async def list_runs(
    limit: int = Query(default=50, ge=1, le=500),
    db: Session = Depends(get_db),
) -> List[HistorySummary]:
    """List saved runs, newest first (headline fields only)."""
    records = (
        db.query(SimulationRunRecord)
        .order_by(SimulationRunRecord.id.desc())
        .limit(limit)
        .all()
    )
    return [_to_summary(r) for r in records]


@router.get("/history/{run_id}", response_model=HistoryEntry)
async def get_run(run_id: int, db: Session = Depends(get_db)) -> HistoryEntry:
    """Return one full saved run, or 404."""
    record = db.get(SimulationRunRecord, run_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"history run {run_id} not found")
    return _to_entry(record)


@router.delete("/history/{run_id}")
async def delete_run(run_id: int, db: Session = Depends(get_db)) -> dict:
    """Delete one saved run, or 404."""
    record = db.get(SimulationRunRecord, run_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"history run {run_id} not found")
    db.delete(record)
    db.commit()
    return {"status": "deleted", "id": run_id}
