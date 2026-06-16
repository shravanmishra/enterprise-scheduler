import asyncio
from datetime import datetime, timedelta

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from activities import ALL_ACTIVITIES  # noqa: F401 — imported for worker registration


@workflow.defn
class NestedSubGroupWorkflow:
    @workflow.run
    async def run(self, payload: dict) -> str:
        workflow.logger.info(f"Spawning Inner Child Cluster Sequence: {payload.get('group_name')}")
        step1 = await workflow.execute_activity(
            "internal_validate_payload", payload,
            start_to_close_timeout=timedelta(minutes=5),
            task_queue="infra-core-queue",
        )
        step2 = await workflow.execute_activity(
            "internal_transform_data", step1,
            start_to_close_timeout=timedelta(minutes=15),
            task_queue="infra-core-queue",
        )
        return f"Nested Cluster Resolved: {step2}"


@workflow.defn
class MasterBatchEngine:
    @workflow.run
    async def run(self, run_date_str: str) -> str:
        current_date = datetime.strptime(run_date_str, "%Y-%m-%d").date()
        workflow.logger.info(f"Starting Pipeline Runner for Date Partition: {run_date_str}")

        active_tasks = {}

        while True:
            # Re-run on every tick so jobs added after workflow start are picked up
            await workflow.execute_activity(
                "init_daily_execution_table", run_date_str,
                start_to_close_timeout=timedelta(minutes=5),
                task_queue="infra-core-queue",
            )
            snapshot = await workflow.execute_activity(
                "get_runnable_jobs_snapshot", run_date_str,
                start_to_close_timeout=timedelta(seconds=15),
                task_queue="infra-core-queue",
            )

            if snapshot["batch_complete"]:
                workflow.logger.info(f"All jobs for {run_date_str} completed.")
                break

            for job in snapshot["ready_jobs"]:
                job_id = job["job_id"]
                if job_id not in active_tasks:
                    can_run = await self._evaluate_schedule_constraints(job, current_date)
                    if can_run:
                        active_tasks[job_id] = asyncio.create_task(self._dispatch_node(job, run_date_str))

            for job_id in list(active_tasks.keys()):
                if active_tasks[job_id].done():
                    try:
                        await active_tasks[job_id]
                    except Exception as e:
                        workflow.logger.error(f"Job [{job_id}] failed: {e}")
                    del active_tasks[job_id]

            await workflow.sleep(5)

        return f"Batch run for {run_date_str} completed successfully."

    async def _evaluate_schedule_constraints(self, job: dict, current_date) -> bool:
        now = workflow.now()

        if job["schedule_time"]:
            fmt = "%H:%M:%S" if job["schedule_time"].count(":") == 2 else "%H:%M"
            sched_time = datetime.strptime(job["schedule_time"], fmt).time()
            target_time = datetime.combine(now.date(), sched_time)
            if now.replace(tzinfo=None) < target_time:
                return False

        if job["use_calendar_validation"]:
            is_valid_day = await workflow.execute_activity(
                "validate_calendar_day", current_date.strftime("%Y-%m-%d"),
                start_to_close_timeout=timedelta(seconds=10),
                task_queue="infra-core-queue",
            )
            if not is_valid_day:
                await workflow.execute_activity(
                    "update_job_status",
                    {"job_id": job["job_id"], "run_date": current_date.strftime("%Y-%m-%d"), "status": "SKIPPED", "err": "Calendar exclusion"},
                    start_to_close_timeout=timedelta(seconds=15),
                    task_queue="infra-core-queue",
                )
                return False

        return True

    async def _dispatch_node(self, job: dict, run_date_str: str):
        job_id = job["job_id"]
        job_type = job["job_type"]
        payload = job["payload"]
        rp_cfg = job.get("retry_policy") or {}

        retry_policy = RetryPolicy(
            maximum_attempts=rp_cfg.get("max_attempts", 3),
            initial_interval=timedelta(seconds=rp_cfg.get("initial_interval_seconds", 1)),
            backoff_coefficient=rp_cfg.get("backoff_coefficient", 2.0),
            maximum_interval=timedelta(seconds=rp_cfg.get("max_interval_seconds", 60)),
        )

        await workflow.execute_activity(
            "update_job_status",
            {"job_id": job_id, "run_date": run_date_str, "status": "RUNNING", "err": None},
            start_to_close_timeout=timedelta(seconds=15),
            task_queue="infra-core-queue",
        )

        try:
            if job_type == "CHILD_WORKFLOW":
                result = await workflow.execute_child_workflow(
                    NestedSubGroupWorkflow.run, payload,
                    id=f"child-workflow-{job_id}-{run_date_str}",
                )
            else:
                result = await workflow.execute_activity(
                    f"act_{job_type.lower()}_runner", payload,
                    task_queue=job["target_queue"],
                    start_to_close_timeout=timedelta(hours=4),
                    heartbeat_timeout=timedelta(minutes=2),
                    retry_policy=retry_policy,
                )

            await workflow.execute_activity(
                "update_job_status",
                {"job_id": job_id, "run_date": run_date_str, "status": "SUCCESS", "err": None, "output": str(result) if result is not None else None},
                start_to_close_timeout=timedelta(seconds=15),
                task_queue="infra-core-queue",
            )
        except Exception as err:
            await workflow.execute_activity(
                "update_job_status",
                {"job_id": job_id, "run_date": run_date_str, "status": "FAILED", "err": str(err), "output": None},
                start_to_close_timeout=timedelta(seconds=15),
                task_queue="infra-core-queue",
            )
            raise
