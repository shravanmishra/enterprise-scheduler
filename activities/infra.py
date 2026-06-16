import json
import sqlite3

from temporalio import activity

from config import DB_FILE
from db_writer import enqueue
from resolver import resolve_payload


@activity.defn
async def init_daily_execution_table(run_date_str: str) -> None:
    await enqueue(op="init_runs", run_date=run_date_str)


@activity.defn
async def get_runnable_jobs_snapshot(run_date_str: str) -> dict:
    """Read-only — hits SQLite directly (WAL mode allows concurrent readers)."""
    conn = sqlite3.connect(DB_FILE)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()

    cursor.execute(
        "SELECT COUNT(*) FROM daily_job_runs WHERE run_date = ? AND status IN ('PENDING', 'RUNNING');",
        (run_date_str,),
    )
    if cursor.fetchone()[0] == 0:
        cursor.close()
        conn.close()
        return {"batch_complete": True, "ready_jobs": []}

    cursor.execute(
        """
        SELECT jd.job_id, jd.job_type, jd.target_queue, jd.schedule_time,
               jd.use_calendar_validation, jd.payload, jd.retry_policy
        FROM daily_job_runs djr
        JOIN job_definitions jd ON djr.job_id = jd.job_id
        WHERE djr.run_date = ? AND djr.status = 'PENDING'
          AND NOT EXISTS (
              SELECT 1 FROM job_dependencies dep
              JOIN daily_job_runs upstream ON dep.depends_on_job_id = upstream.job_id
              WHERE dep.job_id = djr.job_id
                AND upstream.run_date = ?
                AND upstream.status NOT IN ('SUCCESS', 'SKIPPED')
          );
        """,
        (run_date_str, run_date_str),
    )

    ready_jobs = []
    for row in cursor.fetchall():
        job = dict(row)
        job["payload"]      = resolve_payload(json.loads(job["payload"]), run_date_str)
        job["retry_policy"] = json.loads(job["retry_policy"]) if job.get("retry_policy") else {}
        ready_jobs.append(job)

    cursor.close()
    conn.close()
    return {"batch_complete": False, "ready_jobs": ready_jobs}


@activity.defn
async def update_job_status(data: dict) -> None:
    if data["status"] == "RUNNING":
        await enqueue(
            op="set_running",
            run_date=data["run_date"],
            job_id=data["job_id"],
        )
    elif data["status"] == "SKIPPED":
        await enqueue(
            op="set_skipped",
            run_date=data["run_date"],
            job_id=data["job_id"],
            reason=data.get("err"),
        )
    else:
        await enqueue(
            op="set_terminal",
            run_date=data["run_date"],
            job_id=data["job_id"],
            status=data["status"],
            err=data.get("err"),
            output=data.get("output"),
        )


@activity.defn
async def validate_calendar_day(date_str: str) -> bool:
    """Read-only — direct SQLite access."""
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute(
        "SELECT is_business_day FROM business_calendar WHERE calendar_date = ?;",
        (date_str,),
    )
    res = cursor.fetchone()
    cursor.close()
    conn.close()
    return bool(res[0]) if res else True
