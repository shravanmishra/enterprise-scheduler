import json
import sqlite3

from config import DB_FILE

# Default retry policy applied when a job doesn't define its own
DEFAULT_RETRY_POLICY = {
    "max_attempts": 3,
    "initial_interval_seconds": 1,
    "backoff_coefficient": 2.0,
    "max_interval_seconds": 60,
}


def init_and_seed_sqlite():
    print(f"Initializing SQLite Connection Target: {DB_FILE}...")
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute("PRAGMA foreign_keys = ON;")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS job_definitions (
        job_id TEXT PRIMARY KEY,
        job_type TEXT NOT NULL,
        target_queue TEXT NOT NULL,
        schedule_time TEXT,
        use_calendar_validation INTEGER DEFAULT 0,
        payload TEXT NOT NULL,
        retry_policy TEXT NOT NULL DEFAULT '{}'
    );
    """)

    # Migrate existing DB: add columns if absent
    cursor.execute("PRAGMA table_info(job_definitions);")
    columns = {row[1] for row in cursor.fetchall()}
    if "retry_policy" not in columns:
        cursor.execute("ALTER TABLE job_definitions ADD COLUMN retry_policy TEXT NOT NULL DEFAULT '{}';")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS job_dependencies (
        job_id TEXT,
        depends_on_job_id TEXT,
        PRIMARY KEY (job_id, depends_on_job_id),
        FOREIGN KEY (job_id) REFERENCES job_definitions(job_id) ON DELETE CASCADE,
        FOREIGN KEY (depends_on_job_id) REFERENCES job_definitions(job_id) ON DELETE CASCADE
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS business_calendar (
        calendar_date TEXT PRIMARY KEY,
        is_business_day INTEGER DEFAULT 1
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS daily_job_runs (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        run_date      TEXT NOT NULL,
        job_id        TEXT,
        status        TEXT NOT NULL DEFAULT 'PENDING',
        started_at    TEXT,
        completed_at  TEXT,
        error_message TEXT,
        output        TEXT,
        UNIQUE (run_date, job_id),
        FOREIGN KEY (job_id) REFERENCES job_definitions(job_id) ON DELETE CASCADE
    );
    """)

    # Migration: recreate table if id column is missing (old schema had composite PK)
    cursor.execute("PRAGMA table_info(daily_job_runs);")
    run_cols = {row[1] for row in cursor.fetchall()}
    if "id" not in run_cols:
        print("Migrating daily_job_runs: adding id (AUTOINCREMENT) …")
        # Copy only columns that exist in the old table
        existing = [c for c in ["run_date", "job_id", "status", "started_at", "completed_at", "error_message", "output"] if c in run_cols]
        col_csv  = ", ".join(existing)
        cursor.execute("""
        CREATE TABLE daily_job_runs_new (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            run_date      TEXT NOT NULL,
            job_id        TEXT,
            status        TEXT NOT NULL DEFAULT 'PENDING',
            started_at    TEXT,
            completed_at  TEXT,
            error_message TEXT,
            output        TEXT,
            UNIQUE (run_date, job_id),
            FOREIGN KEY (job_id) REFERENCES job_definitions(job_id) ON DELETE CASCADE
        )
        """)
        cursor.execute(f"INSERT INTO daily_job_runs_new ({col_csv}) SELECT {col_csv} FROM daily_job_runs")
        migrated = cursor.rowcount
        cursor.execute("DROP TABLE daily_job_runs")
        cursor.execute("ALTER TABLE daily_job_runs_new RENAME TO daily_job_runs")
        print(f"Migration done: {migrated} rows preserved, id column added.")

    cursor.execute("CREATE INDEX IF NOT EXISTS idx_daily_runs ON daily_job_runs (run_date, status);")

    def rp(max_attempts, initial_seconds=1, coefficient=2.0, max_seconds=60):
        return json.dumps({
            "max_attempts": max_attempts,
            "initial_interval_seconds": initial_seconds,
            "backoff_coefficient": coefficient,
            "max_interval_seconds": max_seconds,
        })

    jobs = [
        # (job_id, job_type, target_queue, schedule_time, use_calendar_validation, payload, retry_policy)
        ("JOB_01_SQL",       "SQL",           "db-workers-queue",       None,       0, json.dumps({"query": "SELECT 1;"}),                                                                            rp(5, 2, 2.0, 30)),
        ("JOB_02_FILE",      "FILEWATCHER",   "win-legacy-queue",       "00:00:00", 0, json.dumps({"directory": ".", "pattern": "*.csv"}),                                                           rp(10, 5, 1.5, 60)),
        ("JOB_03_EXE",       "EXE",           "win-legacy-queue",       None,       0, json.dumps({"path": "cmd.exe", "args": ["/c", "echo Execution Step Running"]}),                               rp(3, 1, 2.0, 30)),
        ("JOB_04_BATCH",     "BATCH",         "win-legacy-queue",       None,       0, json.dumps({"path": "echo.bat", "args": []}),                                                                 rp(3, 1, 2.0, 30)),
        ("JOB_05_SHELL",     "SHELL",         "linux-containers-queue", None,       0, json.dumps({"cmd": "ls -la"}),                                                                                rp(3, 1, 2.0, 30)),
        ("JOB_06_CONTAINER", "CONTAINER",     "linux-containers-queue", None,       0, json.dumps({"image": "alpine:latest", "args": ["echo", "Container Active"]}),                                 rp(2, 5, 2.0, 60)),
        ("JOB_07_PYTHON",    "PYTHON",        "linux-containers-queue", None,       1, json.dumps({"script_path": "script.py", "args": []}),                                                         rp(3, 2, 2.0, 60)),
        ("JOB_08_GOLANG",    "GOLANG",        "linux-containers-queue", None,       0, json.dumps({"binary_path": "./app", "args": []}),                                                             rp(3, 2, 2.0, 60)),
        ("JOB_09_SFTP",      "SFTP",          "network-io-queue",       None,       0, json.dumps({"host": "localhost", "user": "test", "pwd": "pwd", "remote_path": "/inbound", "local_path": "."}),rp(5, 10, 2.0, 120)),
        ("JOB_10_EMAIL",     "EMAIL",         "network-io-queue",       None,       0, json.dumps({"to": "ops@firm.com", "subject": "Alert", "body": "Batch triggered"}),                           rp(3, 5, 1.5, 60)),
        ("JOB_11_SP",        "STOREDPROC",    "db-workers-queue",       None,       0, json.dumps({"proc_name": "calculate_yield", "params": [100]}),                                                rp(5, 2, 2.0, 30)),
        ("JOB_12_CHILD",     "CHILD_WORKFLOW","infra-core-queue",        None,       0, json.dumps({"group_name": "nested-close-out-group"}),                                                         rp(1)),
    ]
    cursor.executemany("INSERT OR REPLACE INTO job_definitions VALUES (?, ?, ?, ?, ?, ?, ?);", jobs)

    dependencies = [
        ("JOB_03_EXE",       "JOB_01_SQL"),
        ("JOB_04_BATCH",     "JOB_01_SQL"),
        ("JOB_05_SHELL",     "JOB_02_FILE"),
        ("JOB_06_CONTAINER", "JOB_03_EXE"),
        ("JOB_07_PYTHON",    "JOB_04_BATCH"),
        ("JOB_08_GOLANG",    "JOB_05_SHELL"),
        ("JOB_09_SFTP",      "JOB_06_CONTAINER"),
        ("JOB_10_EMAIL",     "JOB_07_PYTHON"),
        ("JOB_11_SP",        "JOB_08_GOLANG"),
        ("JOB_12_CHILD",     "JOB_09_SFTP"),
        ("JOB_12_CHILD",     "JOB_10_EMAIL"),
        ("JOB_12_CHILD",     "JOB_11_SP"),
    ]
    cursor.executemany("INSERT OR REPLACE INTO job_dependencies VALUES (?, ?);", dependencies)

    cursor.execute("INSERT OR REPLACE INTO business_calendar VALUES ('2026-06-13', 1);")
    cursor.execute("INSERT OR REPLACE INTO business_calendar VALUES ('2026-06-14', 1);")
    conn.commit()
    cursor.close()
    conn.close()
    print("Database baseline structures seeded successfully.\n")
