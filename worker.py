import asyncio

from temporalio.client import Client
from temporalio.worker import Worker

from activities import ALL_ACTIVITIES
from config import QUEUES, TEMPORAL_HOST
from db import init_and_seed_sqlite
from db_writer import init_queue, writer_loop
from workflows import MasterBatchEngine, NestedSubGroupWorkflow


async def main():
    init_and_seed_sqlite()
    init_queue()                                      # must happen before any activity runs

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
    print("DB writer queue started — batching SQLite writes every 300ms.")
    print("Trigger a run: temporal workflow start --type MasterBatchEngine --task-queue infra-core-queue --input '\"2026-06-14\"' --workflow-id batch-run-2026-06-14")
    print("---")

    # writer_loop runs alongside all workers; cancelled on KeyboardInterrupt
    writer_task = asyncio.create_task(writer_loop())
    try:
        await asyncio.gather(*workers)
    finally:
        writer_task.cancel()
        try:
            await writer_task
        except asyncio.CancelledError:
            pass


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nShutdown signal intercepted. Exiting.")
