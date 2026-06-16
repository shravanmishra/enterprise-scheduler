import json
import sqlite3
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from config import DB_FILE
from resolver import get_all_variables

app = FastAPI(title="Enterprise Scheduler API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_conn():
    conn = sqlite3.connect(os.path.join(os.path.dirname(os.path.dirname(__file__)), DB_FILE))
    conn.row_factory = sqlite3.Row
    return conn


@app.get("/api/runs")
def list_run_dates():
    conn = get_conn()
    cursor = conn.cursor()
    cursor.execute("SELECT DISTINCT run_date FROM daily_job_runs ORDER BY run_date DESC;")
    dates = [row["run_date"] for row in cursor.fetchall()]
    conn.close()
    return dates


@app.get("/api/dag")
def get_dag():
    conn = get_conn()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT job_id, job_type, target_queue, retry_policy, payload, schedule_time, use_calendar_validation "
        "FROM job_definitions;"
    )
    nodes = []
    for row in cursor.fetchall():
        rp      = json.loads(row["retry_policy"]) if row["retry_policy"] else {}
        payload = json.loads(row["payload"])       if row["payload"]       else {}
        nodes.append({
            "id": row["job_id"],
            "job_type": row["job_type"],
            "target_queue": row["target_queue"],
            "max_attempts": rp.get("max_attempts", 3),
            "retry_policy": rp,
            "payload": payload,
            "schedule_time": row["schedule_time"],
            "use_calendar_validation": bool(row["use_calendar_validation"]),
        })

    cursor.execute("SELECT job_id, depends_on_job_id FROM job_dependencies;")
    edges = [{"source": row["depends_on_job_id"], "target": row["job_id"]} for row in cursor.fetchall()]

    conn.close()
    return {"nodes": nodes, "edges": edges}


@app.get("/api/status/{run_date}")
def get_status(run_date: str):
    conn = get_conn()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT djr.id, djr.job_id, djr.status, djr.started_at, djr.completed_at, djr.error_message, djr.output,
               jd.job_type, jd.target_queue, jd.retry_policy
        FROM daily_job_runs djr
        JOIN job_definitions jd ON djr.job_id = jd.job_id
        WHERE djr.run_date = ?
        ORDER BY djr.started_at NULLS LAST, djr.job_id;
        """,
        (run_date,),
    )
    jobs = []
    for row in cursor.fetchall():
        rp = json.loads(row["retry_policy"]) if row["retry_policy"] else {}
        jobs.append({
            "execution_id": row["id"],
            "job_id": row["job_id"],
            "status": row["status"],
            "started_at": row["started_at"],
            "completed_at": row["completed_at"],
            "error_message": row["error_message"],
            "output": row["output"],
            "job_type": row["job_type"],
            "target_queue": row["target_queue"],
            "max_attempts": rp.get("max_attempts", 3),
        })
    conn.close()
    if not jobs:
        raise HTTPException(status_code=404, detail=f"No runs found for {run_date}")
    return jobs


@app.post("/api/force-start/{run_date}/{job_id}")
def force_start(run_date: str, job_id: str):
    """
    Reset a job to PENDING and mark any non-SUCCESS upstream deps as SKIPPED,
    so the running workflow dispatches it on the next tick regardless of dep failures.
    """
    conn = get_conn()
    cursor = conn.cursor()

    # Verify job exists for this run_date
    row = cursor.execute(
        "SELECT status FROM daily_job_runs WHERE run_date=? AND job_id=?",
        (run_date, job_id),
    ).fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail=f"No run found for {job_id} on {run_date}")

    # Mark any FAILED or PENDING upstream deps as SKIPPED so dep check passes
    cursor.execute(
        """
        UPDATE daily_job_runs
           SET status = 'SKIPPED', completed_at = datetime('now'), error_message = 'Skipped by force-start'
         WHERE run_date = ?
           AND job_id IN (SELECT depends_on_job_id FROM job_dependencies WHERE job_id = ?)
           AND status IN ('FAILED', 'PENDING')
        """,
        (run_date, job_id),
    )
    skipped = cursor.rowcount

    # Reset the job itself to PENDING
    cursor.execute(
        """
        UPDATE daily_job_runs
           SET status='PENDING', started_at=NULL, completed_at=NULL,
               error_message=NULL, output=NULL
         WHERE run_date=? AND job_id=?
        """,
        (run_date, job_id),
    )
    conn.commit()
    conn.close()
    return {"job_id": job_id, "run_date": run_date, "deps_skipped": skipped, "status": "PENDING"}


@app.get("/api/variables/{run_date}")
def list_variables(run_date: str):
    """Return the full variable registry with resolved values for the given run_date."""
    return get_all_variables(run_date)


@app.get("/api/blockers/{run_date}")
def get_blockers(run_date: str):
    conn = get_conn()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT djr.job_id, dep.depends_on_job_id, upstream.status
        FROM daily_job_runs djr
        JOIN job_dependencies dep ON dep.job_id = djr.job_id
        JOIN daily_job_runs upstream ON dep.depends_on_job_id = upstream.job_id AND upstream.run_date = djr.run_date
        WHERE djr.run_date = ? AND djr.status = 'PENDING' AND upstream.status != 'SUCCESS';
        """,
        (run_date,),
    )
    blockers: dict[str, list] = {}
    for row in cursor.fetchall():
        blockers.setdefault(row["job_id"], []).append({
            "depends_on": row["depends_on_job_id"],
            "status": row["status"],
        })
    conn.close()
    return blockers
