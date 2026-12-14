import test from "node:test";
import assert from "node:assert/strict";
import { evenSample, summarizeRings, type CallRings } from "../lib/ring-race";

const at = (s: number, ms = 0) => new Date(Date.UTC(2026, 11, 8, 22, 0, s, ms)).toISOString();
const ring = (name: string, ringS: number, connectedS?: number, key = name) => ({
  key,
  name,
  ringingAt: at(ringS),
  connectedAt: connectedS === undefined ? undefined : at(connectedS, 200),
  delayMs: connectedS === undefined ? undefined : (connectedS - ringS) * 1000 + 200,
});
const call = (id: string, ...participants: CallRings["participants"]): CallRings => ({
  conversationSpaceId: id,
  participants,
});

test("an agent who keeps beating the other ringing phones is flagged", () => {
  const calls = Array.from({ length: 12 }, (_, i) =>
    call(
      `c${i}`,
      ring("Fast", 0, i < 10 ? 0 : 4),
      ring("Ann", 0, i >= 10 ? 0 : undefined),
      ring("Bob", 0),
      ring("Cy", 1),
    ),
  );
  const { agents, contested, conversations } = summarizeRings(calls);
  assert.equal(conversations, 12);
  assert.equal(contested, 12);
  const fast = agents.find((a) => a.name === "Fast")!;
  assert.equal(fast.contestedWon, 10);
  assert.equal(fast.expectedWins, 3);
  assert.equal(fast.flag, "review");
  assert.equal(agents[0].name, "Fast");
  assert.equal(agents.find((a) => a.name === "Bob")!.flag, "none");
});

test("phones that ring one after another are not counted as a race", () => {
  const { agents, contested } = summarizeRings([call("c1", ring("Ann", 0), ring("Bob", 20, 22))]);
  assert.equal(contested, 0);
  const bob = agents.find((a) => a.name === "Bob")!;
  assert.equal(bob.answered, 1);
  assert.equal(bob.contestedWon, 0);
  assert.equal(agents.find((a) => a.name === "Ann")!.answerRate, 0);
});

test("two devices for one agent count once and unreadable calls are reported", () => {
  const result = summarizeRings([
    call("c1", ring("Ann", 0, undefined, "u1"), ring("Ann", 0, 1, "u1"), ring("Bob", 0)),
    { conversationSpaceId: "c2", participants: [], error: "GoTo 404" },
  ]);
  assert.equal(result.unreadable, 1);
  const ann = result.agents.find((a) => a.name === "Ann")!;
  assert.equal(ann.offered, 1);
  assert.equal(ann.answered, 1);
});

test("even sampling spreads picks across the whole list", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  assert.deepEqual(evenSample(items, 5), [0, 2, 4, 6, 8]);
  assert.deepEqual(evenSample(items, 20), items);
  assert.deepEqual(evenSample(items, 0), []);
});
