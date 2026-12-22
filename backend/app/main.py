"""DeadlockLab FastAPI application entry point.

Configures the FastAPI app, CORS middleware, and includes API routers.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db import init_db
from app.routers import history, simulate, stream


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Create the history tables on startup (idempotent)."""
    init_db()
    yield


app = FastAPI(
    title="DeadlockLab",
    description="Web-based visual simulator of deadlock prevention algorithms",
    version="0.1.0",
    lifespan=lifespan,
)

# CORS configuration for frontend communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routers
app.include_router(simulate.router, prefix="/api", tags=["simulation"])
app.include_router(history.router, prefix="/api", tags=["history"])
app.include_router(stream.router, prefix="/api", tags=["stream"])


@app.get("/")
async def root() -> dict[str, str]:
    """Health check endpoint."""
    return {"message": "DeadlockLab API is running"}


@app.get("/health")
async def health() -> dict[str, str]:
    """Health check endpoint for orchestration."""
    return {"status": "healthy"}