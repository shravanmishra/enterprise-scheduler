import asyncio

from temporalio.client import Client
from temporalio.worker import Worker

from activities import ALL_ACTIVITIES
from config import QUEUES, TEMPORAL_HOST
from db import init_and_seed_sqlite
from workflows import MasterBatchEngine, NestedSubGroupWorkflow


async def main():
    init_and_seed_sqlite()

    client = await Client.connect(TEMPORAL_HOST)

    workers = []
    for q in QUEUES:
        workers.append(
            Worker(
                client,
                task_queue=q,
                workflows=[MasterBatchEngine, NestedSubGroupWorkflow] if q == "infra-core-queue" else [],
                activities=ALL_ACTIVITIES,
            ).run()
        )

    print("---")
    print("ALL 5 WORKER TASK QUEUES ONLINE.")
    print("Trigger a run: temporal workflow start --type MasterBatchEngine --task-queue infra-core-queue --input '\"2026-06-13\"' --workflow-id batch-run-2026-06-13")
    print("---")
    await asyncio.gather(*workers)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nShutdown signal intercepted. Exiting.")
