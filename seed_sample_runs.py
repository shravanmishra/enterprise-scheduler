"""
Seed sample daily_job_runs for a given date (default: today).
Creates a realistic finance EOD run with mixed statuses for demo purposes.
Usage: python3 seed_sample_runs.py [YYYY-MM-DD]
"""
import json
import os
import random
import sqlite3
import sys
from datetime import datetime, timedelta

DB = os.path.join(os.path.dirname(__file__), "orchestrator.db")


def seed_runs(db_path: str, run_date: str):
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    cur.execute("SELECT COUNT(*) as cnt FROM job_definitions")
    if cur.fetchone()["cnt"] == 0:
        print("No job definitions found — run seed_finance_jobs.py first.")
        conn.close()
        return

    cur.execute("DELETE FROM daily_job_runs WHERE run_date = ?", (run_date,))

    cur.execute("""
        SELECT jd.job_id, jd.job_type
        FROM job_definitions jd
        LEFT JOIN job_dependencies dep ON dep.job_id = jd.job_id
        LEFT JOIN job_dependencies dep2 ON dep2.depends_on_job_id = jd.job_id
        GROUP BY jd.job_id
        ORDER BY jd.job_id
    """)
    all_jobs = cur.fetchall()

    # Build a topological layer order so we can assign realistic timings
    cur.execute("SELECT job_id, depends_on_job_id FROM job_dependencies")
    deps = cur.fetchall()
    parents = {j["job_id"]: [] for j in all_jobs}
    for d in deps:
        parents[d["job_id"]].append(d["depends_on_job_id"])

    # Assign execution layers (BFS)
    layers = {}
    remaining = list(parents.keys())
    layer = 0
    assigned = set()
    while remaining:
        ready = [j for j in remaining if all(p in assigned for p in parents[j])]
        if not ready:
            break
        for j in ready:
            layers[j] = layer
            assigned.add(j)
        remaining = [j for j in remaining if j not in assigned]
        layer += 1

    # Base time: 6:00 AM, each layer adds ~15-40 min
    base = datetime.strptime(f"{run_date} 06:00:00", "%Y-%m-%d %H:%M:%S")

    # Status distribution: 70% SUCCESS, 15% PENDING, 10% RUNNING, 5% FAILED
    statuses = (
        ["SUCCESS"] * 70 + ["PENDING"] * 15 + ["RUNNING"] * 10 + ["FAILED"] * 5
    )
    random.seed(42)

    rows = []
    for job in all_jobs:
        jid   = job["job_id"]
        lyr   = layers.get(jid, 0)
        status = random.choice(statuses)

        # Deeper layers more likely to be PENDING (not yet reached)
        if lyr >= 3 and random.random() < 0.4:
            status = "PENDING"
        if lyr >= 4 and random.random() < 0.6:
            status = "PENDING"

        start_offset = timedelta(minutes=lyr * random.randint(15, 35) + random.randint(0, 10))
        started_at   = None
        completed_at = None
        output       = None
        error_msg    = None

        if status in ("SUCCESS", "FAILED", "RUNNING"):
            started_at = (base + start_offset).isoformat(sep="T", timespec="seconds")

        if status == "SUCCESS":
            run_secs     = random.randint(5, 180)
            completed_at = (datetime.fromisoformat(started_at) + timedelta(seconds=run_secs)).isoformat()
            output       = f"Completed successfully in {run_secs}s. Records processed: {random.randint(100, 50000):,}"

        elif status == "FAILED":
            run_secs     = random.randint(5, 60)
            completed_at = (datetime.fromisoformat(started_at) + timedelta(seconds=run_secs)).isoformat()
            error_msg    = random.choice([
                "ORA-01555: snapshot too old",
                "Connection timeout after 30s: db-primary:5432",
                "Assertion failed: expected 0 breaks, got 3",
                "FileNotFoundError: /data/market/eod/prices.csv",
                "KeyError: 'PX_LAST' — Bloomberg field not returned",
            ])

        rows.append((jid, run_date, status, started_at, completed_at, error_msg, output))

    cur.executemany(
        "INSERT INTO daily_job_runs (job_id, run_date, status, started_at, completed_at, error_message, output) VALUES (?,?,?,?,?,?,?)",
        rows,
    )
    conn.commit()

    counts = {}
    for _, _, s, *_ in rows:
        counts[s] = counts.get(s, 0) + 1

    print(f"Seeded {len(rows)} job runs for {run_date}:")
    for s, n in sorted(counts.items()):
        print(f"  {s:10s}: {n}")
    conn.close()


if __name__ == "__main__":
    run_date = sys.argv[1] if len(sys.argv) > 1 else datetime.today().strftime("%Y-%m-%d")
    seed_runs(DB, run_date)
    print(f"\nRefresh the UI — select date {run_date} in the dropdown.")
