import json
import sqlite3
from datetime import datetime

from temporalio import activity

from config import DB_FILE


@activity.defn
async def init_daily_execution_table(run_date_str: str):
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute(
        "INSERT OR IGNORE INTO daily_job_runs (run_date, job_id, status) SELECT ?, job_id, 'PENDING' FROM job_definitions;",
        (run_date_str,),
    )
    conn.commit()
    cursor.close()
    conn.close()


@activity.defn
async def get_runnable_jobs_snapshot(run_date_str: str) -> dict:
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
        SELECT jd.job_id, jd.job_type, jd.target_queue, jd.schedule_time, jd.use_calendar_validation, jd.payload, jd.retry_policy
        FROM daily_job_runs djr
        JOIN job_definitions jd ON djr.job_id = jd.job_id
        WHERE djr.run_date = ? AND djr.status = 'PENDING'
          AND NOT EXISTS (
              SELECT 1 FROM job_dependencies dep
              JOIN daily_job_runs upstream ON dep.depends_on_job_id = upstream.job_id
              WHERE dep.job_id = djr.job_id AND upstream.run_date = ? AND upstream.status != 'SUCCESS'
          );
        """,
        (run_date_str, run_date_str),
    )

    ready_jobs = []
    for row in cursor.fetchall():
        job = dict(row)
        job["payload"] = json.loads(job["payload"])
        job["retry_policy"] = json.loads(job["retry_policy"]) if job.get("retry_policy") else {}
        ready_jobs.append(job)

    cursor.close()
    conn.close()
    return {"batch_complete": False, "ready_jobs": ready_jobs}


@activity.defn
async def update_job_status(data: dict):
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    now = datetime.now().isoformat()
    if data["status"] == "RUNNING":
        cursor.execute(
            "UPDATE daily_job_runs SET status=?, started_at=? WHERE run_date=? AND job_id=?;",
            (data["status"], now, data["run_date"], data["job_id"]),
        )
    else:
        cursor.execute(
            "UPDATE daily_job_runs SET status=?, completed_at=?, error_message=? WHERE run_date=? AND job_id=?;",
            (data["status"], now, data["err"], data["run_date"], data["job_id"]),
        )
    conn.commit()
    cursor.close()
    conn.close()


@activity.defn
async def validate_calendar_day(date_str: str) -> bool:
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute("SELECT is_business_day FROM business_calendar WHERE calendar_date = ?;", (date_str,))
    res = cursor.fetchone()
    cursor.close()
    conn.close()
    return bool(res[0]) if res else True
