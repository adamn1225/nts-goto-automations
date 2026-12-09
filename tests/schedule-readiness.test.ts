import test from "node:test";
import assert from "node:assert/strict";
import { scheduleBlockers, type SchedulerStatus } from "../lib/schedule-readiness";
import type { Schedule } from "../lib/types";

const schedule: Schedule = {
  id: "test",
  label: "Noah test",
  time: "17:00",
  days: [1, 2, 3, 4, 5],
  queueIds: ["overflow"],
  enabled: true,
};

const ready: SchedulerStatus = {
  enabled: true,
  writesEnabled: true,
  accountSelected: true,
  mode: "live",
  allowlist: ["overflow"],
};

test("readiness exposes the worker, live-write and queue-allowlist blockers separately", () => {
  const blockers = scheduleBlockers(schedule, {
    ...ready,
    enabled: false,
    writesEnabled: false,
    allowlist: [],
  });

  assert.equal(blockers.length, 3);
  assert.match(blockers[0], /QUEUE_WORKER_ENABLED=false/);
  assert.match(blockers[1], /GOTO_ENABLE_WRITES=false/);
  assert.match(blockers[2], /not allowed/);
});

test("ready live schedules require all gates, including an account and selected queues", () => {
  assert.deepEqual(scheduleBlockers(schedule, ready), []);
  assert.match(scheduleBlockers(schedule, { ...ready, accountSelected: false })[0], /GoTo account/);
  assert.match(scheduleBlockers({ ...schedule, queueIds: [] }, ready)[0], /target queue/);
});

test("demo schedules require the worker but not live-write permission", () => {
  assert.deepEqual(
    scheduleBlockers(schedule, {
      ...ready,
      mode: "demo",
      writesEnabled: false,
      accountSelected: false,
      allowlist: [],
    }),
    [],
  );
});
