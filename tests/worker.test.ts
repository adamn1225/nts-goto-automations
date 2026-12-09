process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { easternParts } from "../lib/schedule";
import type { Run, Member } from "../lib/types";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "nts-worker-tests-"));
process.env.GOTO_MODE = "demo";
process.env.GOTO_ACCOUNT_KEY = "";
test("two worker processes execute a due reset once and leave a rejoined broker alone", { timeout: 30000 }, async () => {
    const { put, list, schedules, db } = await import("../lib/db");
    const local = easternParts(new Date());
    for (const s of (await schedules()))
        (await put("schedules", s.id, { ...s, enabled: false }));
    for (const id of ["overlap-one", "overlap-two"])
        (await put("schedules", id, { id, label: id, time: local.time, days: [local.day], queueIds: ["demo-test-180"], enabled: true }));
    const workers = [1, 2].map(() => spawn(process.execPath, ["--import", "tsx", "scripts/worker.ts"], { cwd: process.cwd(), env: { ...process.env, QUEUE_WORKER_ENABLED: "true" }, stdio: ["ignore", "pipe", "pipe"] }));
    const output: string[] = [];
    for (const w of workers) {
        w.stdout.on("data", b => output.push(String(b)));
        w.stderr.on("data", b => output.push(String(b)));
    }
    try {
        const end = Date.now() + 12000;
        while (Date.now() < end && !(await list<Run>("runs")).some(r => r.status === "complete"))
            await new Promise(r => setTimeout(r, 100));
        const runs = (await list<Run>("runs"));
        assert.equal(runs.length, 1, output.join(""));
        assert.equal(runs[0].status, "complete");
        assert.equal(runs[0].outcomes.length, 2);
        (await put("demo", "members", [{ userKey: "demo-andrew", name: "Andrew" }] satisfies Member[]));
        await new Promise(r => setTimeout(r, 10500));
        assert.equal((await list<Run>("runs")).length, 1);
        assert.equal(((await db()).prepare("SELECT COUNT(*) AS n FROM occurrences").get() as {
            n: number;
        }).n, 1);
        assert.ok(output.some(s => s.includes("Queue worker started")));
        const { get } = await import("../lib/db");
        assert.equal((await get<Member[]>("demo", "members"))?.length, 1);
    }
    finally {
        await Promise.all(workers.map(w => new Promise<void>(resolve => { if (w.exitCode !== null)
            return resolve(); w.once("exit", () => resolve()); w.kill("SIGTERM"); })));
    }
});
