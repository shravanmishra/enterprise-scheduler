import sqlite3
from config import DB_FILE


def print_dag():
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()

    cursor.execute("SELECT job_id, job_type, target_queue FROM job_definitions;")
    jobs = {row[0]: {"type": row[1], "queue": row[2]} for row in cursor.fetchall()}

    cursor.execute("SELECT job_id, depends_on_job_id FROM job_dependencies;")
    deps = cursor.fetchall()
    cursor.close()
    conn.close()

    # Build children map (what each job unlocks)
    children: dict[str, list[str]] = {j: [] for j in jobs}
    parents: dict[str, list[str]] = {j: [] for j in jobs}
    for job_id, dep_id in deps:
        children[dep_id].append(job_id)
        parents[job_id].append(dep_id)

    roots = [j for j in jobs if not parents[j]]

    def render(job_id: str, prefix: str = "", is_last: bool = True):
        connector = "└── " if is_last else "├── "
        meta = jobs[job_id]
        print(f"{prefix}{connector}{job_id}  [{meta['type']} → {meta['queue']}]")
        child_prefix = prefix + ("    " if is_last else "│   ")
        kids = sorted(children[job_id])
        for i, child in enumerate(kids):
            render(child, child_prefix, i == len(kids) - 1)

    print("\nJob Dependency Tree\n" + "=" * 60)
    for i, root in enumerate(sorted(roots)):
        render(root, is_last=i == len(roots) - 1)
    print()


def print_blockers(run_date: str | None = None):
    conn = sqlite3.connect(DB_FILE)
    cursor = conn.cursor()

    cursor.execute("SELECT job_id FROM job_definitions;")
    all_jobs = {row[0] for row in cursor.fetchall()}

    cursor.execute("SELECT job_id, depends_on_job_id FROM job_dependencies;")
    deps = cursor.fetchall()

    # Live statuses if a run_date was given
    statuses = {}
    if run_date:
        cursor.execute("SELECT job_id, status FROM daily_job_runs WHERE run_date = ?;", (run_date,))
        statuses = {row[0]: row[1] for row in cursor.fetchall()}

    cursor.close()
    conn.close()

    parents: dict[str, list[str]] = {j: [] for j in all_jobs}
    for job_id, dep_id in deps:
        parents[job_id].append(dep_id)

    multi_parent = {j: p for j, p in parents.items() if len(p) > 1}

    label = f" (run_date={run_date})" if run_date else ""
    print(f"\nJobs waiting on multiple predecessors{label}\n" + "=" * 60)
    for job_id, prereqs in sorted(multi_parent.items()):
        job_status = statuses.get(job_id, "—")
        print(f"\n  {job_id}  [status: {job_status}]  is blocked until ALL of:")
        for p in sorted(prereqs):
            p_status = statuses.get(p, "—")
            done = "✓" if p_status == "SUCCESS" else "✗"
            print(f"    {done}  {p}  [{p_status}]")
    print()


if __name__ == "__main__":
    import sys
    run_date = sys.argv[1] if len(sys.argv) > 1 else None
    print_dag()
    print_blockers(run_date)
