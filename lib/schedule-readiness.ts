import type { Schedule } from "./types";

export type SchedulerStatus = {
  enabled: boolean;
  writesEnabled: boolean;
  accountSelected: boolean;
  mode: "demo" | "live";
  allowlist: string[];
};

export function scheduleBlockers(schedule: Schedule, status: SchedulerStatus): string[] {
  const blockers: string[] = [];

  if (!status.enabled) {
    blockers.push("Automatic scheduling is OFF on this server (QUEUE_WORKER_ENABLED=false).");
  }

  if (status.mode === "live") {
    if (!status.writesEnabled) {
      blockers.push("Live GoTo changes are OFF on this server (GOTO_ENABLE_WRITES=false).");
    }

    if (!status.accountSelected) {
      blockers.push("Select the shared GoTo account before running live schedules.");
    }

    const blocked = schedule.queueIds.filter(
      (id) => !status.allowlist.includes("*") && !status.allowlist.includes(id),
    );

    if (blocked.length) {
      blockers.push(`${blocked.length} selected queue(s) are not allowed for app changes.`);
    }
  }

  if (!schedule.queueIds.length) {
    blockers.push("Select at least one target queue.");
  }

  return blockers;
}
