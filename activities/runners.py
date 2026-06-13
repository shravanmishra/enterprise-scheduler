import asyncio
import glob
import os
import sqlite3
import subprocess
import sys

from temporalio import activity

from config import DB_FILE


def _run_cmd(cmd: list) -> str:
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Error {res.returncode}: {res.stderr}")
    return res.stdout


@activity.defn
async def act_sql_runner(p: dict) -> str:
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()
    cursor.execute(p["query"])
    conn.commit()
    cursor.close()
    conn.close()
    return "SQL statement executed."


@activity.defn
async def act_storedproc_runner(p: dict) -> str:
    return f"Mock StoredProc {p['proc_name']} executed."


@activity.defn
async def act_exe_runner(p: dict) -> str:
    return _run_cmd([p["path"]] + p.get("args", []))


@activity.defn
async def act_batch_runner(p: dict) -> str:
    return _run_cmd(["cmd.exe", "/c", p["path"]] + p.get("args", []))


@activity.defn
async def act_shell_runner(p: dict) -> str:
    # Use "cmd" for an inline shell string; "path" for a script file
    if "cmd" in p:
        return _run_cmd(["/bin/sh", "-c", p["cmd"]])
    return _run_cmd(["/bin/sh", p["path"]] + p.get("args", []))


@activity.defn
async def act_container_runner(p: dict) -> str:
    return _run_cmd(["docker", "run", "--rm", p["image"]] + p.get("args", []))


@activity.defn
async def act_python_runner(p: dict) -> str:
    return _run_cmd([sys.executable, p["script_path"]] + p.get("args", []))


@activity.defn
async def act_golang_runner(p: dict) -> str:
    return _run_cmd([p["binary_path"]] + p.get("args", []))


@activity.defn
async def act_sftp_runner(p: dict) -> str:
    return f"Mocked SFTP Pull from {p['host']} complete."


@activity.defn
async def act_filewatcher_runner(p: dict) -> str:
    path = os.path.join(p["directory"], p["pattern"])
    for _ in range(3):
        match = glob.glob(path)
        if match:
            return f"Found file match: {match[0]}"
        activity.heartbeat("Checking directories...")
        await asyncio.sleep(2)
    with open("mock_transaction.csv", "w") as f:
        f.write("id,amount\n1,500\n")
    return "Simulated fallback mock transaction dataset file dumped."


@activity.defn
async def act_email_runner(p: dict) -> str:
    return f"Mock Dispatch to {p['to']} logged."


@activity.defn
async def internal_validate_payload(p: dict) -> dict:
    return p


@activity.defn
async def internal_transform_data(p: dict) -> str:
    return f"Transformed payload: {p}"
