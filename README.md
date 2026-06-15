# Enterprise Batch Scheduler

A polyglot enterprise batch orchestration engine built on [Temporal](https://temporal.io/). It models a real-world financial batch pipeline: 100 finance-domain jobs are defined in SQLite, dependencies form a DAG with up to 5 levels, and each job dispatches to the appropriate worker queue based on its type.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                 MasterBatchEngine                   │  ← Temporal Workflow
│   JIT loop: poll DB → evaluate constraints → run   │
└────────────────────┬────────────────────────────────┘
                     │ dispatches to
        ┌────────────┼──────────────────────────────────────┐
        ▼            ▼             ▼            ▼           ▼
  infra-core    win-legacy    linux-ctr    network-io   db-workers
  SHELL,SCRIPT  EXE,BATCH     SHELL,PY     FW,SFTP      SQL,STOREDPROC
```

## Finance DAG — 100 Jobs, 5 Levels

```
BUSINESS_DATE_INITIALIZATION  ──► HOLIDAY_CALENDAR_VERIFICATION
                              └──► T_PLUS_SETTLEMENT_DATES_CALCULATION

EOD_MARKET_DATA_RECEIPT       ──► EQUITY_EOD_PRICE_PULL ──► EQUITY_PRICE_QUALITY_CHECK
                              │                         └──► PORTFOLIO_REVALUATION_ENGINE ──► TOTAL_FUND_NAV_COMPUTATION ──► FUND_NAV_SIGN_OFF_AND_APPROVAL
                              ├──► FX_CLOSING_RATES_PULL ─────────────────────────────────┘
                              ├──► GOVERNMENT_BOND_YIELD_PULL ──► YIELD_CURVE_CONSTRUCTION
                              ├──► CORPORATE_BOND_SPREAD_PULL ──► CREDIT_RISK_SCORE_UPDATE
                              └──► COMMODITY_PRICE_PULL

TRADE_CAPTURE_BLOTTER_CLOSE   ──► TRADE_STATIC_ENRICHMENT ──► SETTLEMENT_AGENT_ROUTING ──► DTC_SETTLEMENT_DELIVERY_INSTRUCT
                              └──► TRADE_ALLOCATION_PROCESSING ──► BLOCK_TRADE_POSITION_SPLIT ──► ALLOCATION_CONFIRMATION_DISPATCH

...and 75 more jobs across Risk, Reconciliation, Regulatory Reporting, and Client Reporting
```

## Prerequisites

- Python 3.11
- Node.js 18+ (for the React UI)
- [Temporal CLI](https://docs.temporal.io/cli) — `brew install temporal`

## Setup

```bash
# Create and activate the Python virtual environment
python3.11 -m venv ~/venv3.11
source ~/venv3.11/bin/activate

# Install Python dependencies
pip install temporalio fastapi uvicorn

# Install UI dependencies
cd ui && npm install && cd ..
```

## Commands to Run

### 1. Seed the database (first time or to reset)

```bash
# Seed 100 finance-domain job definitions (max 5 levels)
python3 seed_finance_jobs.py

# Seed sample execution data for a specific date (for UI demo without Temporal)
python3 seed_sample_runs.py 2026-06-14
```

### 2. Start the Temporal dev server

```bash
temporal server start-dev
```

Web UI available at [http://localhost:8233](http://localhost:8233)

### 3. Start the API server

```bash
source ~/venv3.11/bin/activate
python3 -m uvicorn api.main:app --host 0.0.0.0 --port 8000 --reload --app-dir .
```

API available at [http://localhost:8000](http://localhost:8000)

### 4. Start the workers (in a separate terminal)

```bash
source ~/venv3.11/bin/activate
python3 worker.py
```

Brings up all 5 task queues:
- `infra-core-queue` — SHELL, orchestration workflows
- `win-legacy-queue` — EXE, legacy Windows jobs
- `linux-containers-queue` — SHELL containers, Python scripts
- `network-io-queue` — FILEWATCHER, SFTP, REST
- `db-workers-queue` — SQL, STOREDPROC

### 5. Start the React UI (in a separate terminal)

```bash
cd ui && npm run dev
```

UI available at [http://localhost:5173](http://localhost:5173)

### 6. Trigger a batch run for a given date

```bash
temporal workflow start \
  --type MasterBatchEngine \
  --task-queue infra-core-queue \
  --input '"2026-06-14"' \
  --workflow-id batch-run-2026-06-14
```

Replace `2026-06-14` with your target run date.

### 7. Monitor a running workflow

```bash
# Watch workflow status
temporal workflow describe --workflow-id batch-run-2026-06-14

# Stream workflow history
temporal workflow show --workflow-id batch-run-2026-06-14 --follow
```

## Supported Job Types

| Type | Queue | Description |
|------|-------|-------------|
| `SQL` | db-workers-queue | Execute a SQL statement |
| `STOREDPROC` | db-workers-queue | Call a stored procedure |
| `EXE` | win-legacy-queue | Run a Windows executable |
| `SHELL` | linux-containers-queue / infra-core-queue | Run a shell command |
| `FILEWATCHER` | network-io-queue | Poll a directory for a file pattern |

## Database Schema

| Table | Purpose |
|-------|---------|
| `job_definitions` | Static job config — type, queue, payload, schedule_time, retry_policy |
| `job_dependencies` | DAG edges — which jobs must complete before another can run |
| `business_calendar` | Authorized run dates for calendar-validated jobs |
| `daily_job_runs` | Per-date execution state: `PENDING → RUNNING → SUCCESS/FAILED/SKIPPED` |

## UI Features

| Feature | How to use |
|---------|-----------|
| **Definition view** | Toggle to *Definition* — browse the DAG structure without execution state |
| **Execution view** | Toggle to *Execution* — select a run date to see live job statuses |
| **DAG graph** | Switch to *Graph* view — click a node to highlight its full dependency path |
| **Tree view** | Switch to *Tree* view — expand/collapse hierarchies, click a row for payload & deps |
| **Search** | Type in the search box to filter by job name; click a Type chip to filter by type |
| **Payload** | Click any job row → *Payload* tab to see its configuration |

## Notes

- Windows job types (`EXE`) will FAIL on macOS/Linux — expected; downstream jobs blocked on a FAILED parent will stay PENDING.
- The `FILEWATCHER` activity generates a mock file after 3 polling attempts if no real file is found, allowing the pipeline to self-resolve locally.
- Temporal's determinism rules require `workflow.now()` and `workflow.sleep()` inside workflow code instead of `datetime.now()` / `asyncio.sleep()`.
- After editing `api/main.py`, restart the API server — uvicorn `--reload` can miss changes if the process was started from a different directory.
