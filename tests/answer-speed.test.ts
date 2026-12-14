import test from "node:test";
import assert from "node:assert/strict";
import { summarizeAnswerSpeed, type Visit } from "../lib/answer-speed";

const visits = (name: string, times: number[], callOutcome = "ANSWERED"): Visit[] =>
  times.map((agentRingTime) => ({ agent: { name }, agentRingTime, callOutcome }));

test("near-instant answers are flagged for review, normal agents are not", () => {
  const report = summarizeAnswerSpeed(
    [
      ...visits("Fast Agent", Array(12).fill(0)),
      ...visits("Normal Agent", [3, 5, 8, 4, 12, 6, 2, 9, 7, 5, 4, 10]),
    ],
    10,
  );
  const fast = report.agents.find((a) => a.name === "Fast Agent")!;
  const normal = report.agents.find((a) => a.name === "Normal Agent")!;
  assert.equal(fast.flag, "review");
  assert.equal(normal.flag, "none");
  assert.equal(report.agents[0].name, "Fast Agent");
});

test("agents below the minimum call count are never flagged", () => {
  const report = summarizeAnswerSpeed(visits("New Agent", [0, 0, 0]), 10);
  assert.equal(report.agents[0].flag, "none");
});

test("the report carries an evenly spread, time-ordered sample of calls for the ring race", () => {
  const items = Array.from({ length: 250 }, (_, i) => ({
    agent: { name: `Agent ${i % 5}` },
    agentRingTime: 3,
    callOutcome: "ANSWERED",
    startTime: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    conversationSpaceIds: [`c${i}`],
  }));
  const { sample } = summarizeAnswerSpeed(items.reverse(), 1);
  assert.equal(sample.length, 200);
  assert.equal(sample[0].conversationSpaceIds[0], "c0");
  assert.ok(sample.every((s, i) => i === 0 || s.startedAt! > sample[i - 1].startedAt!));
  assert.ok(Number(sample.at(-1)!.conversationSpaceIds[0].slice(1)) > 230);
});

test("each agent keeps their newest calls with valid conversation references for drill-down", () => {
  const report = summarizeAnswerSpeed(
    [
      {
        agent: { name: "Pat", userKey: "u1" },
        agentRingTime: 2,
        callOutcome: "ANSWERED",
        startTime: "2026-12-01T10:00:00Z",
        conversationSpaceIds: ["old"],
      },
      {
        agent: { name: "Pat", userKey: "u1" },
        agentRingTime: 3,
        callOutcome: "ANSWERED",
        startTime: "2026-12-03T10:00:00Z",
        conversationSpaceIds: ["new", "../bad"],
      },
      {
        agent: { name: "Pat", userKey: "u1" },
        agentRingTime: 3,
        callOutcome: "ANSWERED",
        startTime: "2026-12-02T10:00:00Z",
      },
    ],
    1,
  );
  const [pat] = report.agents;
  assert.equal(pat.userKey, "u1");
  assert.deepEqual(
    pat.recent.map((c) => c.conversationSpaceIds),
    [["new"], ["old"]],
  );
});

test("unanswered visits and visits without an agent ring time are ignored", () => {
  const report = summarizeAnswerSpeed(
    [
      ...visits("Agent", [4, 5], "ANSWERED"),
      ...visits("Agent", [0, 0], "ABANDONED"),
      { callOutcome: "ANSWERED", agentRingTime: 0 },
      { agent: { name: "Agent" }, callOutcome: "ANSWERED" },
    ],
    1,
  );
  assert.equal(report.agents.length, 1);
  assert.equal(report.agents[0].calls, 2);
  assert.equal(report.totalVisits, 6);
});
