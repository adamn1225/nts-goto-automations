process.env.STORAGE_BACKEND = "sqlite";
delete process.env.NETLIFY;
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerRings, answerTimings } from "../lib/answer-speed";
import { pickAgentTiming, summarizeTimings } from "../lib/answer-timing";
import { demoReport } from "../lib/evidence";
import { saveTokens } from "../lib/goto";
import type { Evidence } from "../lib/types";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "nts-timing-"));
process.env.TOKEN_ENCRYPTION_KEY = "ab".repeat(32);
process.env.GOTO_MODE = "live";
process.env.GOTO_ACCOUNT_KEY = "123";

const evidence = (over: Partial<Evidence>): Evidence => ({
  conversationSpaceId: "c1",
  participantId: "p1",
  lineId: "line-1",
  name: "Sample Agent",
  queueIds: [],
  quality: "complete",
  notes: [],
  ...over,
});

test("agent matching prefers user key, falls back to name, and picks the connected leg", () => {
  const rows = [
    evidence({ participantId: "a", userKey: "u1", name: "Pat", ringingAt: "t" }),
    evidence({
      participantId: "b",
      userKey: "u1",
      name: "Pat",
      delayMs: 320,
      connectedAt: "2026-01-01T00:00:01Z",
    }),
    evidence({
      participantId: "c",
      userKey: "u2",
      name: "Pat",
      delayMs: 90,
      connectedAt: "2026-01-01T00:00:00Z",
    }),
  ];
  assert.equal(pickAgentTiming(rows, { userKey: "u1", name: "Pat" })?.participantId, "b");
  assert.equal(
    pickAgentTiming([evidence({ userKey: undefined, name: "  sample  AGENT " })], {
      name: "Sample Agent",
    })?.participantId,
    "p1",
  );
  assert.equal(pickAgentTiming(rows, { userKey: "nobody" }), undefined);
});

test("millisecond summary flags near-instant and robotically consistent answers", () => {
  assert.equal(summarizeTimings([120, 200, 180, 90, 450, 300]).flag, "review");
  assert.equal(summarizeTimings([2400, 6100, 3800, 9000, 1500, 4300, 5200, 2900]).flag, "none");
  assert.equal(summarizeTimings([1500, 1550, 1520, 1510, 1540, 1530, 1560, 1505]).flag, "watch");
  assert.equal(summarizeTimings([100, 120, 90]).flag, "none");
  assert.equal(summarizeTimings([]).count, 0);
});

test("answer timing fetches each call's report and measures the agent's ring-to-connect", async () => {
  await saveTokens({ access_token: "test", expires_in: 3600, scope: "voice-admin.v1.read" });
  await assert.rejects(
    () =>
      answerTimings({ agent: { name: "Sample agent" }, calls: [{ conversationSpaceIds: ["c1"] }] }),
    /Reconnect GoTo with cr.v1.read/,
  );
  await saveTokens({ access_token: "test", expires_in: 3600, scope: "cr.v1.read" });
  const original = globalThis.fetch;
  const requested: string[] = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requested.push(url);
    if (url.endsWith("/other")) return Response.json({ ...demoReport(), accountKey: "999" });
    if (url.endsWith("/empty"))
      return Response.json({
        ...demoReport(),
        participants: [],
        callStates: [
          {
            id: "s",
            sequenceNumber: 1,
            timestamp: "2026-12-08T22:05:00.000Z",
            type: "STARTING",
            participants: [],
          },
        ],
      });
    return Response.json({ ...demoReport(), accountKey: "123" });
  };
  try {
    const { timings } = await answerTimings({
      agent: { name: "Sample agent" },
      calls: [
        {
          conversationSpaceIds: ["empty", "good"],
          startedAt: "2026-12-08T22:05:00Z",
          ringSeconds: 0,
        },
        { conversationSpaceIds: ["other"] },
      ],
    });
    assert.equal(timings[0].delayMs, 240);
    assert.equal(timings[0].conversationSpaceId, "good");
    assert.equal(timings[0].ringSeconds, 0);
    assert.match(timings[1].error || "", /does not belong to the configured account/);
    assert.ok(requested.every((u) => u.includes("/call-events-report/v1/reports/")));
    await assert.rejects(
      () => answerTimings({ agent: { name: "A" }, calls: [{ conversationSpaceIds: ["../x"] }] }),
      /Invalid conversation/,
    );
    await assert.rejects(
      () =>
        answerTimings({
          agent: { name: "A" },
          calls: Array.from({ length: 11 }, () => ({ conversationSpaceIds: ["c"] })),
        }),
      /1 to 10 calls/,
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("ring race returns every participant who rang, with exact timestamps", async () => {
  await saveTokens({ access_token: "test", expires_in: 3600, scope: "cr.v1.read" });
  const line = (id: string, name: string, userKey: string) => ({
    id,
    legId: `${id}-leg`,
    type: { value: "LINE", lineId: `line-${id}`, name, userKey },
  });
  const [fast, slow] = [line("p1", "Fast Agent", "u1"), line("p2", "Slow Agent", "u2")];
  const state = (n: number, timestamp: string, type: string, participants: object[]) => ({
    id: `s${n}`,
    sequenceNumber: n,
    timestamp,
    type,
    participants,
  });
  const report = {
    ...demoReport(),
    accountKey: "123",
    participants: [fast, slow],
    callStates: [
      state(1, "2026-12-08T22:05:00.000Z", "STARTING", []),
      state(2, "2026-12-08T22:05:02.000Z", "ACTIVE", [
        { ...fast, status: { value: "RINGING" } },
        { ...slow, status: { value: "RINGING" } },
      ]),
      state(3, "2026-12-08T22:05:02.180Z", "ACTIVE", [{ ...fast, status: { value: "CONNECTED" } }]),
      state(4, "2026-12-08T22:05:30.000Z", "ENDING", []),
    ],
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (input) =>
    String(input).endsWith("/bad") ? new Response("{}", { status: 404 }) : Response.json(report);
  try {
    const { rings } = await answerRings({
      calls: [
        { conversationSpaceIds: ["good"], startedAt: "2026-12-08T22:05:00Z" },
        { conversationSpaceIds: ["bad"] },
      ],
    });
    assert.deepEqual(
      rings[0].participants.map((p) => [p.key, p.delayMs]),
      [
        ["u1", 180],
        ["u2", undefined],
      ],
    );
    assert.equal(rings[1].participants.length, 0);
    assert.match(rings[1].error || "", /GoTo 404/);
    await assert.rejects(() => answerRings({ calls: [] }), /1 to 10 calls/);
  } finally {
    globalThis.fetch = original;
  }
});
