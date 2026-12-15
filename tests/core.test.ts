process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze, demoReport } from "../lib/evidence";
import { due, easternParts, nextRun, runLabel, validateSchedule } from "../lib/schedule";
import { assertWritable } from "../lib/config";
import { authorized, guard, encrypt, decrypt, sign, verified } from "../lib/security";
import type { Member, Schedule } from "../lib/types";
import type { QueueProvider } from "../lib/goto";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "nts-queue-tests-"));
process.env.GOTO_MODE = "demo";
process.env.SESSION_SECRET = "test-session-secret-with-more-than-32-characters";
process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
const schedule: Schedule = { id: "custom", label: "Close", time: "17:00", days: [1, 2, 3, 4, 5], queueIds: ["q"], enabled: true };
test("5pm Eastern follows standard and daylight time", () => {
    assert.ok(due(schedule, new Date("2026-12-08T22:00:00Z")));
    assert.ok(due(schedule, new Date("2026-07-08T21:00:00Z")));
    assert.equal(due(schedule, new Date("2026-07-08T22:00:00Z")), false);
});
test("weekends and disabled schedules do not run", () => {
    assert.equal(due(schedule, new Date("2026-12-12T22:00:00Z")), false);
    assert.equal(due({ ...schedule, enabled: false }, new Date("2026-12-08T22:00:00Z")), false);
    assert.ok(due({ ...schedule, days: [6] }, new Date("2026-12-12T22:00:00Z")));
});
test("next run finds the earliest enabled schedule across weekends and daylight time", () => {
    const early: Schedule = { ...schedule, id: "early", label: "Open", time: "08:30" };
    const tuesdayAfternoon = new Date("2026-12-08T21:00:00Z");
    const today = nextRun([schedule, early], tuesdayAfternoon)!;
    assert.equal(today.at.toISOString(), "2026-12-08T22:00:00.000Z");
    assert.equal(runLabel(today.at, tuesdayAfternoon), "Today 5:00 PM");
    const fridayNight = new Date("2026-12-11T23:00:00Z");
    const monday = nextRun([schedule, early], fridayNight)!;
    assert.equal(monday.schedule.id, "early");
    assert.equal(monday.at.toISOString(), "2026-12-14T13:30:00.000Z");
    assert.equal(runLabel(monday.at, fridayNight), "Mon 8:30 AM");
    assert.equal(nextRun([schedule], new Date("2026-07-08T20:00:00Z"))!.at.toISOString(), "2026-07-08T21:00:00.000Z");
    assert.equal(nextRun([schedule], new Date("2027-03-13T15:00:00Z"))!.at.toISOString(), "2027-03-15T21:00:00.000Z");
    assert.equal(runLabel(new Date("2026-12-09T22:00:00Z"), tuesdayAfternoon), "Tomorrow 5:00 PM");
});
test("next run ignores disabled schedules and honors one-time dates", () => {
    assert.equal(nextRun([{ ...schedule, enabled: false }], new Date("2026-12-08T12:00:00Z")), undefined);
    const once: Schedule = { ...schedule, date: "2026-12-10", days: [4] };
    assert.equal(nextRun([once], new Date("2026-12-08T12:00:00Z"))!.at.toISOString(), "2026-12-10T22:00:00.000Z");
    assert.equal(nextRun([once], new Date("2026-12-11T12:00:00Z")), undefined);
});
test("arbitrary times, midnight, and DST repeat-hour dates are stable", () => {
    assert.equal(validateSchedule({ ...schedule, time: "03:27" }).time, "03:27");
    assert.equal(easternParts(new Date("2026-12-09T05:00:00Z")).time, "00:00");
    assert.deepEqual(easternParts(new Date("2026-11-01T05:30:00Z")), easternParts(new Date("2026-11-01T06:30:00Z")));
    assert.throws(() => validateSchedule({ ...schedule, time: "25:00" }));
    assert.throws(() => validateSchedule({ ...schedule, days: [] }));
    assert.throws(() => validateSchedule({ ...schedule, queueIds: [] }));
});
test("report timing uses participant ringing, not arrival at queue", () => {
    const [e] = analyze(demoReport());
    assert.equal(e.delayMs, 240);
    assert.equal(e.quality, "complete");
    assert.equal(e.name, "Sample agent");
});
test("out-of-order delivery and exact duplicates do not change timing", () => {
    const r = demoReport();
    r.callStates.reverse();
    r.callStates.push(structuredClone(r.callStates[0]));
    const [e] = analyze(r);
    assert.equal(e.delayMs, 240);
    assert.equal(e.quality, "complete");
});
test("missing sequence, missing ring, and multiple queues stay incomplete", () => {
    const r = demoReport();
    r.callStates[2].sequenceNumber = 4;
    r.callStates[3].sequenceNumber = 5;
    assert.equal(analyze(r)[0].quality, "incomplete");
    const missing = demoReport();
    missing.callStates[1].participants = [];
    assert.equal(analyze(missing)[0].delayMs, undefined);
    assert.equal(analyze(missing)[0].quality, "incomplete");
    const multi = demoReport();
    multi.callStates[2].interactiveVoiceResponseSystems = [{ type: { value: "CALL_QUEUE", queueId: "another" } }];
    assert.equal(analyze(multi)[0].quality, "incomplete");
});
test("empty final participant array preserves context; truncation is flagged", () => {
    const r = demoReport();
    assert.equal(r.callStates.at(-1)!.participants.length, 0);
    assert.equal(analyze(r).length, 1);
    r.truncated = true;
    assert.equal(analyze(r)[0].quality, "incomplete");
});
test("negative timestamps and outbound calls are not treated as fast pickups", () => {
    const r = demoReport();
    r.callStates[2].timestamp = "2026-12-08T22:05:01.000Z";
    assert.equal(analyze(r)[0].delayMs, undefined);
    assert.equal(analyze(r)[0].quality, "incomplete");
    assert.throws(() => analyze({ ...demoReport(), direction: "OUTBOUND" }));
    assert.throws(() => analyze({}));
});
test("session signatures and encrypted tokens reject tampering", () => {
    const signed = sign("payload");
    assert.equal(verified(signed), "payload");
    assert.equal(verified(signed + "x"), undefined);
    const ciphertext = encrypt({ refresh: "test-secret" });
    assert.ok(!ciphertext.includes("test-secret"));
    assert.deepEqual(decrypt(ciphertext), { refresh: "test-secret" });
    assert.throws(() => decrypt(ciphertext.slice(0, -4) + "abcd"));
});
test("live authorization and writes fail closed; same-origin is required", async () => {
    process.env.GOTO_MODE = "live";
    process.env.GOTO_ACCOUNT_KEY = "test-account";
    process.env.GOTO_ENABLE_WRITES = "false";
    assert.equal(await authorized(new Request("http://localhost:3000/api/control")), false);
    await assert.rejects(async () => (await assertWritable("q")));
    process.env.GOTO_ENABLE_WRITES = "true";
    process.env.GOTO_ALLOWED_QUEUE_IDS = "q";
    await assert.doesNotReject(async () => (await assertWritable("q")));
    await assert.rejects(async () => (await assertWritable("other")));
    process.env.GOTO_ALLOWED_QUEUE_IDS = "*";
    await assert.doesNotReject(async () => (await assertWritable("other")));
    process.env.GOTO_ALLOWED_QUEUE_IDS = "";
    await assert.rejects(async () => (await assertWritable("ui-queue")));
    const { put, remove } = await import("../lib/db");
    (await put("allowed-queues", "ui-queue", { id: "ui-queue" }));
    await assert.doesNotReject(async () => (await assertWritable("ui-queue")));
    (await remove("allowed-queues", "ui-queue"));
    await assert.rejects(async () => (await assertWritable("ui-queue")));
    process.env.GOTO_MODE = "demo";
    process.env.GOTO_ACCOUNT_KEY = "";
    await assert.rejects(() => guard(new Request("http://localhost:3000/api/control", { headers: { Origin: "https://example.com" } }), true));
});
test("snapshot reset leaves new arrivals, verifies users, and cannot replay", async () => {
    const { preview, execute } = await import("../lib/operations");
    let members: Member[] = [{ userKey: "one" }, { userKey: "two" }];
    const sent: string[] = [];
    const p: QueueProvider = { queues: async () => [{ id: "q", name: "test", extensionNumber: "180", type: "BASIC" }], members: async () => [...members], membership: async (_, key) => { sent.push(key); members = members.filter(m => m.userKey !== key); } };
    const plan = await preview("q", p);
    members.push({ userKey: "new-arrival" });
    const run = await execute(plan.id, "test", p);
    assert.equal(run.status, "complete");
    assert.deepEqual(sent, ["one", "two"]);
    assert.deepEqual(members, [{ userKey: "new-arrival" }]);
    await assert.rejects(() => execute(plan.id, "test", p), /already been executed/);
});
test("ambiguous remote outcome is stored and never automatically repeated", async () => {
    const { preview, execute } = await import("../lib/operations");
    let attempts = 0;
    const p: QueueProvider = { queues: async () => [{ id: "q", name: "test", extensionNumber: "180", type: "BASIC" }], members: async () => [{ userKey: "one" }], membership: async () => { attempts++; throw new Error("Simulated response lost after write"); } };
    const plan = await preview("q", p), run = await execute(plan.id, "test", p);
    assert.equal(attempts, 1);
    assert.equal(run.status, "partial");
    assert.equal(run.outcomes[0].status, "uncertain");
});
test("rejoined users are reported without another logout", async () => {
    const { preview, execute } = await import("../lib/operations");
    let attempts = 0;
    const p: QueueProvider = { queues: async () => [{ id: "q", name: "test", extensionNumber: "180", type: "BASIC" }], members: async () => [{ userKey: "one" }], membership: async () => { attempts++; } };
    const run = await execute((await preview("q", p)).id, "test", p);
    assert.equal(run.outcomes[0].status, "still_logged_in");
    assert.equal(attempts, 1);
});
test("expired previews, parallel leases, and duplicate schedule occurrences are rejected", async () => {
    const { preview, execute } = await import("../lib/operations");
    const { put, lease, release, claimOccurrence } = await import("../lib/db");
    const p: QueueProvider = { queues: async () => [{ id: "q", name: "test", extensionNumber: "180", type: "BASIC" }], members: async () => [], membership: async () => { throw new Error("Should not mutate"); } };
    const plan = await preview("q", p);
    (await put("plans", plan.id, { ...plan, expiresAt: Date.now() - 1 }));
    await assert.rejects(() => execute(plan.id, "test", p), /expired/);
    const valid = await preview("q", p), owner = (await lease("queue:q"))!;
    await assert.rejects(() => execute(valid.id, "test", p), /in progress/);
    (await release("queue:q", owner));
    assert.equal((await claimOccurrence("test-occurrence")), true);
    assert.equal((await claimOccurrence("test-occurrence")), false);
});
test("expired GoTo credentials keep setup accessible without reporting an empty live roster as healthy", async () => {
    process.env.GOTO_MODE = "live";
    process.env.GOTO_ACCOUNT_KEY = "expired-test-account";
    process.env.ADMIN_PASSWORD = "test-admin-password-only";
    try {
        const { saveTokens } = await import("../lib/goto");
        (await saveTokens({ access_token: "fake-expired-test-token", expires_in: 1, scope: "voice-admin.v1.read" }));
        const { GET } = await import("../app/api/control/route");
        const request = new Request("http://localhost:3000/api/control", { headers: { Cookie: `nts_session=${sign(String(Date.now() + 60000))}` } });
        assert.ok(await authorized(request));
        const response = await GET(request), data = await response.json();
        assert.equal(response.status, 200);
        assert.ok(data.readError.includes("expired"));
        assert.equal(data.connection.connected, true);
        assert.ok(Array.isArray(data.schedules));
        // The expiry check above fails before any network request can be issued.
    }
    finally {
        process.env.GOTO_MODE = "demo";
        process.env.GOTO_ACCOUNT_KEY = "";
        delete process.env.ADMIN_PASSWORD;
    }
});
