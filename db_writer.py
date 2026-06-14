"""
db_writer.py
Single-writer pattern for SQLite.

All DB mutations are put onto an asyncio.Queue.
A background task (writer_loop) drains the queue every FLUSH_INTERVAL seconds
and commits the whole batch in one transaction — avoiding "database is locked"
errors that come from concurrent activity coroutines hitting SQLite directly.

Reads (get_runnable_jobs_snapshot, validate_calendar_day) remain direct because
SQLite allows unlimited concurrent readers in WAL mode.
"""
import asyncio
import logging
import sqlite3
from datetime import datetime
from typing import Any

from config import DB_FILE

logger = logging.getLogger(__name__)

FLUSH_INTERVAL = 0.3   # seconds between batch commits
MAX_BATCH      = 100   # max ops per commit

_queue: asyncio.Queue | None = None


# ── Public API ────────────────────────────────────────────────────────────────

def init_queue() -> asyncio.Queue:
    """Call once before starting Temporal workers."""
    global _queue
    _queue = asyncio.Queue()
    _enable_wal()
    return _queue


def get_queue() -> asyncio.Queue:
    if _queue is None:
        raise RuntimeError("DB write queue not initialised — call init_queue() first.")
    return _queue


async def enqueue(**kwargs: Any) -> None:
    """Non-blocking: put one write operation on the queue."""
    await get_queue().put(kwargs)


async def writer_loop() -> None:
    """
    Background asyncio task.
    Collects up to MAX_BATCH items within FLUSH_INTERVAL seconds,
    then commits them all in a single SQLite transaction.
    """
    q = get_queue()
    logger.info("[db_writer] started — batch=%d flush=%.2fs", MAX_BATCH, FLUSH_INTERVAL)
    total_ops = 0

    while True:
        batch: list[dict] = []
        deadline = asyncio.get_running_loop().time() + FLUSH_INTERVAL

        # Drain queue until batch full or flush interval expires
        while len(batch) < MAX_BATCH:
            remaining = deadline - asyncio.get_running_loop().time()
            if remaining <= 0:
                break
            try:
                item = await asyncio.wait_for(q.get(), timeout=remaining)
                batch.append(item)
            except asyncio.TimeoutError:
                break

        if batch:
            loop = asyncio.get_running_loop()
            await loop.run_in_executor(None, _commit_batch, batch)
            total_ops += len(batch)
            logger.debug("[db_writer] flushed %d ops (total %d)", len(batch), total_ops)


# ── Internal ──────────────────────────────────────────────────────────────────

def _enable_wal() -> None:
    """Enable WAL mode once — allows concurrent reads during writes."""
    conn = sqlite3.connect(DB_FILE)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.close()


def _commit_batch(batch: list[dict]) -> None:
    """
    Runs in a thread-pool executor (not the event loop thread).
    All ops share one connection + one transaction → single fsync.
    """
    conn = sqlite3.connect(DB_FILE, timeout=30, check_same_thread=False)
    try:
        with conn:                          # auto BEGIN / COMMIT / ROLLBACK
            for item in batch:
                _apply(conn, item)
    except Exception:
        logger.exception("[db_writer] batch commit failed (%d ops)", len(batch))
    finally:
        conn.close()


def _apply(conn: sqlite3.Connection, item: dict) -> None:
    op  = item["op"]
    now = datetime.now().isoformat()

    if op == "init_runs":
        conn.execute(
            "INSERT OR IGNORE INTO daily_job_runs (run_date, job_id, status) "
            "SELECT ?, job_id, 'PENDING' FROM job_definitions;",
            (item["run_date"],),
        )

    elif op == "set_running":
        conn.execute(
            "UPDATE daily_job_runs SET status='RUNNING', started_at=? "
            "WHERE run_date=? AND job_id=?;",
            (now, item["run_date"], item["job_id"]),
        )

    elif op == "set_terminal":
        conn.execute(
            "UPDATE daily_job_runs SET status=?, completed_at=?, error_message=?, output=? "
            "WHERE run_date=? AND job_id=?;",
            (item["status"], now, item.get("err"), item.get("output"),
             item["run_date"], item["job_id"]),
        )

    elif op == "set_skipped":
        conn.execute(
            "UPDATE daily_job_runs SET status='SKIPPED', completed_at=?, error_message=? "
            "WHERE run_date=? AND job_id=?;",
            (now, item.get("reason"), item["run_date"], item["job_id"]),
        )

    else:
        logger.warning("[db_writer] unknown op '%s' — skipped", op)
