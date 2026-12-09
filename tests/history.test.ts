process.env.STORAGE_BACKEND="sqlite";delete process.env.NETLIFY;
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { historyWindow, history, queueRow, summaryRow } from "../lib/history";
import { saveTokens } from "../lib/goto";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "nts-history-"));
process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
process.env.GOTO_MODE = "live";
process.env.GOTO_ACCOUNT_KEY = "123";
const range = { start: "2026-12-08T12:00:00Z", end: "2026-12-08T22:00:00Z" };
test("history rejects invalid/reversed/oversized windows", () => { assert.throws(() => historyWindow("bad", range.end)); assert.throws(() => historyWindow(range.end, range.start)); assert.throws(() => historyWindow("2026-01-01", "2026-12-01")); assert.equal(historyWindow(range.start, range.end).endTime, "2026-12-08T22:00:00.000Z"); });
test("queue time preserves zero and provider whole-second ring values", () => { const r = queueRow({ startTime: range.start, waitTime: 0, agentRingTime: 2, queue: { name: "Test", id: "q" }, conversationSpaceIds: ["c1", "c2"] }, 0); assert.equal(r.waitSeconds, 0); assert.equal(r.ringSeconds, 2); assert.deepEqual(r.conversationIds, ["c1", "c2"]); });
test("summary without answer is not assigned an invented answer duration", () => { const r = summaryRow({ conversationSpaceId: "c", accountKey: "123", callCreated: range.start, callerOutcome: "MISSED" }); assert.equal(r.ringSeconds, undefined); assert.equal(r.outcome, "MISSED"); });
test("missing grant is explicit and does not call GoTo", async () => { (await saveTokens({ access_token: "test", expires_in: 3600, scope: "voice-admin.v1.read" })); await assert.rejects(() => history(new URLSearchParams(range)), /Reconnect GoTo with cr.v1.read/); });
test("calls preserve page markers and validate returned account", async () => { (await saveTokens({ access_token: "test", expires_in: 3600, scope: "cr.v1.read" })); const original = globalThis.fetch; let bad = false; globalThis.fetch = async (input) => { const url = new URL(String(input)); assert.equal(url.searchParams.get("pageMarker"), "next"); assert.equal(url.searchParams.get("accountKey"), "123"); return Response.json({ items: [{ accountKey: bad ? "other" : "123", conversationSpaceId: "c", callCreated: range.start }], nextPageMarker: "more" }); }; try {
    const query = new URLSearchParams({ ...range, marker: "next" });
    const result = await history(query);
    assert.equal(result.rows.length, 1);
    assert.equal("nextPageMarker" in result && result.nextPageMarker, "more");
    bad = true;
    await assert.rejects(() => history(query), /selected account/);
}
finally {
    globalThis.fetch = original;
} });
test("queue history sends documented read-query POST with queue filter", async () => { (await saveTokens({ access_token: "test", expires_in: 3600, scope: "queue-caller.v1.read" })); const original = globalThis.fetch; globalThis.fetch = async (input, init) => { assert.ok(String(input).endsWith("/accounts/123/queue-caller-details")); assert.equal(init?.method, "POST"); assert.deepEqual(JSON.parse(String(init?.body)).queueIds, ["q"]); return Response.json({ items: [] }); }; try {
    const r = await history(new URLSearchParams({ ...range, source: "queues", queueId: "q" }));
    assert.equal(r.rows.length, 0);
}
finally {
    globalThis.fetch = original;
} });
