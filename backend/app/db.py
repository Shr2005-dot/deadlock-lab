"""SQLite persistence for simulation history (SQLAlchemy 2.x).

Each saved run is a single row: headline fields denormalised for cheap
list views, plus the full config / result / metrics as JSON columns so a
saved run can be re-opened or re-run exactly as it was executed.

The database URL comes from ``DEADLOCKLAB_DB_URL`` (default:
``sqlite:///./deadlocklab.db`` relative to the working directory), which
lets tests point the app at a throwaway database file.
"""

import os
from datetime import datetime, timezone
from typing import Iterator, Optional

from sqlalchemy import JSON, Column, DateTime, Integer, String, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker, Session

DATABASE_URL = os.environ.get("DEADLOCKLAB_DB_URL", "sqlite:///./deadlocklab.db")

_connect_args = (
    {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
)
engine = create_engine(DATABASE_URL, connect_args=_connect_args)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

Base = declarative_base()


class SimulationRunRecord(Base):
    """One saved simulation run."""

    __tablename__ = "simulation_runs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    algorithm = Column(String, nullable=False, index=True)
    stopped_reason = Column(String, nullable=False, default="")
    total_ticks = Column(Integer, nullable=False, default=0)
    total_events = Column(Integer, nullable=False, default=0)
    total_deadlocks = Column(Integer, nullable=False, default=0)
    # Full fidelity payloads (JSON-serialisable model dumps).
    metrics_json = Column(JSON, nullable=True)
    config_json = Column(JSON, nullable=False)
    result_json = Column(JSON, nullable=False)


def init_db() -> None:
    """Create tables if they do not exist (idempotent)."""
    Base.metadata.create_all(bind=engine)


def get_db() -> Iterator[Session]:
    """FastAPI dependency yielding a scoped session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
