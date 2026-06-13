# Enterprise Batch Scheduler

A polyglot enterprise batch orchestration engine built on [Temporal](https://temporal.io/). It models a real-world financial batch pipeline: jobs are defined in SQLite, dependencies form a DAG, and each job dispatches to the appropriate worker queue based on its type.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                 MasterBatchEngine                   │  ← Temporal Workflow
│   JIT loop: poll DB → evaluate constraints → run   │
└────────────────────┬────────────────────────────────┘
                     │ dispatches to
        ┌────────────┼────────────────────┐
        ▼            ▼                    ▼
  infra-core    win-legacy-queue    linux-containers-queue
  -queue        (EXE, BATCH)        (SHELL, CONTAINER,
  (SQL, SP,                          PYTHON, GOLANG)
   EMAIL, SFTP,
   FILEWATCHER)
```

### Job Dependency Graph

```
JOB_01_SQL ──► JOB_03_EXE ──► JOB_06_CONTAINER ──► JOB_12_CHILD
           └──► JOB_04_BATCH ──► JOB_07_PYTHON ──────────────────► JOB_12_CHILD
JOB_02_FILE ──► JOB_05_SHELL ──► JOB_08_GOLANG ──► JOB_11_SP ──► JOB_12_CHILD
                                               └──► JOB_09_SFTP ──► JOB_12_CHILD
                                               └──► JOB_10_EMAIL ──► JOB_12_CHILD
```

## Prerequisites

- Python 3.11
- [Temporal CLI](https://docs.temporal.io/cli) (`brew install temporal`)

## Setup

```bash
python3.11 -m venv ~/venv3.11
source ~/venv3.11/bin/activate
pip install temporalio
```

## Running

**1. Start the Temporal dev server** (with Web UI):
```bash
temporal server start-dev
```

**2. Start the worker** (in a separate terminal):
```bash
source ~/venv3.11/bin/activate
python orch_engine.py
```

The worker seeds the SQLite database (`orchestrator.db`) on first run and brings up 5 task queues.

**3. Trigger a batch run**:
```bash
temporal workflow start \
  --type MasterBatchEngine \
  --task-queue infra-core-queue \
  --input '"2026-06-13"' \
  --workflow-id batch-run-2026-06-13
```

**4. Monitor** at [http://localhost:8233](http://localhost:8233)

## Supported Job Types

| Type | Queue | Description |
|------|-------|-------------|
| `SQL` | db-workers-queue | Execute a SQL statement |
| `STOREDPROC` | db-workers-queue | Call a stored procedure |
| `EXE` | win-legacy-queue | Run a Windows executable |
| `BATCH` | win-legacy-queue | Run a `.bat` file via `cmd.exe` |
| `SHELL` | linux-containers-queue | Run a shell script |
| `CONTAINER` | linux-containers-queue | Run a Docker container |
| `PYTHON` | linux-containers-queue | Run a Python script |
| `GOLANG` | linux-containers-queue | Run a compiled Go binary |
| `SFTP` | network-io-queue | Pull files from an SFTP server |
| `FILEWATCHER` | network-io-queue | Poll a directory for a file pattern |
| `EMAIL` | network-io-queue | Send an email notification |
| `CHILD_WORKFLOW` | infra-core-queue | Spawn a nested `NestedSubGroupWorkflow` |

## Database Schema

| Table | Purpose |
|-------|---------|
| `job_definitions` | Static job config (type, queue, schedule, payload) |
| `job_dependencies` | DAG edges — which jobs must succeed before another runs |
| `business_calendar` | Authorized run dates for calendar-validated jobs |
| `daily_job_runs` | Per-date execution state (`PENDING → RUNNING → SUCCESS/FAILED/SKIPPED`) |

## Notes

- Windows job types (`EXE`, `BATCH`) will fail on macOS/Linux — expected behaviour; downstream jobs that only depend on successful parents will be blocked accordingly.
- The `FILEWATCHER` activity generates a mock `mock_transaction.csv` file after 3 polling attempts if no real file is found, allowing the demo pipeline to self-resolve locally.
- Temporal's determinism rules require using `workflow.now()` and `workflow.sleep()` inside workflow code instead of `datetime.now()` / `asyncio.sleep()`.
