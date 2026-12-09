import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
async function main() {
    const { config } = await import("../lib/config");
    const { audit, schedules, claimOccurrence, put } = await import("../lib/db");
    const { due, easternParts } = await import("../lib/schedule");
    const { preview, execute } = await import("../lib/operations");
    const enabled = process.env.QUEUE_WORKER_ENABLED === "true";
    if (!enabled) {
        console.error("Worker is disabled. Set QUEUE_WORKER_ENABLED=true to run enabled schedules.");
        process.exit(1);
    }
    let stopping = false;
    const heartbeat = setInterval(() => { void put("meta", "worker", { at: new Date().toISOString(), pid: process.pid }).catch(() => console.error("Worker heartbeat failed.")); }, 10000);
    process.on("SIGINT", () => { stopping = true; });
    process.on("SIGTERM", () => { stopping = true; });
    console.log(`Queue worker started (${(await config()).mode}); America/New_York. Missed minutes are not replayed.`);
    while (!stopping) {
        const now = new Date();
        (await put("meta", "worker", { at: now.toISOString(), pid: process.pid }));
        for (const schedule of (await schedules()).filter(s => due(s, now)))
            for (const queueId of schedule.queueIds) {
                const local = easternParts(now);
                const key = `${local.date}:${schedule.time}:${queueId}`;
                if (!(await claimOccurrence(key)))
                    continue;
                (await audit("schedule.started", `${schedule.id}: ${queueId}; ${local.date} ${schedule.time} Eastern`));
                try {
                    const plan = await preview(queueId,undefined,schedule);
                    // Do not run a late reset after slow discovery or a long earlier queue.
                    if (!due(schedule, new Date()))
                        throw new Error("Scheduled minute elapsed before execution; occurrence skipped.");
                    await execute(plan.id, `schedule:${schedule.id}`);
                }
                catch (error) {
                    (await audit("schedule.failed", `${schedule.id}: ${error instanceof Error ? error.message : "Unknown failure"}`));
                    console.error("Scheduled agent action failed; inspect audit history.");
                }
            }
        await new Promise(r => setTimeout(r, 10000));
    }
    clearInterval(heartbeat);
    console.log("Queue worker stopped.");
}
main().catch(() => { console.error("Worker stopped unexpectedly. Check server configuration and audit history."); process.exit(1); });
