import { randomUUID } from "node:crypto";
import { assertWritable, config } from "./config";
import { audit, get, put, list, lease, release } from "./db";
import { provider, type QueueProvider } from "./goto";
import type { Plan, Run } from "./types";

export async function preview(queueId: string, p: QueueProvider = provider()): Promise<Plan> {
  const queue = (await p.queues()).find(q => q.id === queueId);
  if (!queue) throw new Error("Queue not found in the selected account.");
  const plan: Plan = { id: randomUUID(), queue, members: await p.members(queueId), mode: config().mode, account: config().account, expiresAt: Date.now()+120_000 };
  put("plans", plan.id, plan);
  audit("reset.preview", `${queue.name}: ${plan.members.length} users; plan ${plan.id}`);
  return plan;
}
export async function execute(planId: string, actor: string, p: QueueProvider = provider()) {
  const plan = get<Plan>("plans",planId);
  if (!plan || plan.expiresAt < Date.now() || plan.mode !== config().mode || plan.account !== config().account) throw new Error("Preview expired. Refresh the roster and preview again.");
  assertWritable(plan.queue.id);
  const owner = lease(`queue:${plan.queue.id}`, 600_000);
  if (!owner) throw new Error("This queue already has an operation in progress.");
  try {
    // A plan is single use across processes. Persist its run before any remote mutation.
    if (get<Run>("runs",planId)) throw new Error("This preview has already been executed. Check its run history.");
    const run: Run = { id: planId, queueId: plan.queue.id, queueName: plan.queue.name, createdAt: new Date().toISOString(), actor, mode: config().mode, status: "running", outcomes: plan.members.map(m=>({userKey:m.userKey,status:"pending"})) };
    put("runs",run.id,run);
    audit("reset.started",`${run.id}: ${run.outcomes.length} users; ${actor}`);
    try {
      // Only the approved snapshot is touched. New arrivals are left alone.
      const current = new Set((await p.members(plan.queue.id)).map(m=>m.userKey));
      // Bound the run duration so the per-queue lease cannot expire while we mutate.
      const deadline = Date.now()+480_000;
      for (const item of run.outcomes) {
        if (Date.now()>deadline) { item.status="uncertain"; item.detail="Run deadline reached; no request sent."; continue; }
        if (!current.has(item.userKey)) { item.status="already_out"; continue; }
        item.status="attempting"; put("runs",run.id,run);
        audit("logout.attempt",`${run.id}: ${item.userKey}`);
        try {
          await p.membership(plan.queue.id,item.userKey,false);
          const stillIn = (await p.members(plan.queue.id)).some(m=>m.userKey===item.userKey);
          item.status=stillIn ? "still_logged_in" : "verified_out";
          item.detail=stillIn ? "Present after request; may have logged back in. No automatic retry." : "Absent in the post-request roster.";
        } catch (error) {
          item.status="uncertain";
          item.detail=error instanceof Error ? error.message : "Request outcome unknown.";
          // Never repeat a possibly completed logout: the user may have rejoined.
        }
        put("runs",run.id,run);
        audit("logout.result",`${run.id}: ${item.userKey} ${item.status}${item.detail ? `; ${item.detail}` : ""}`);
      }
      run.status=run.outcomes.every(o=>["verified_out","already_out"].includes(o.status)) ? "complete" : "partial";
    } catch(error) {
      run.status="partial";
      for (const item of run.outcomes.filter(o=>o.status==="pending" || o.status==="attempting")) { item.status="uncertain"; item.detail=error instanceof Error ? error.message : "Roster check failed."; }
    }
    run.finishedAt=new Date().toISOString(); put("runs",run.id,run);
    audit("reset.finished",`${run.id}: ${run.status}`);
    return run;
  } finally { release(`queue:${plan.queue.id}`,owner); }
}
export function runs() {
  const result=list<Run>("runs");
  for (const run of result) if (run.status==="running" && Date.now()-Date.parse(run.createdAt)>600_000) {
    run.status="interrupted";
    for (const item of run.outcomes.filter(o=>["pending","attempting"].includes(o.status))) { item.status="uncertain"; item.detail="Process interrupted. Inspect current roster before starting a new preview."; }
    put("runs",run.id,run);
  }
  return result;
}
export async function changeMember(queueId: string,userKey: string,login: boolean) {
  assertWritable(queueId);
  if (!(await provider().queues()).some(q=>q.id===queueId)) throw new Error("Queue not found in selected account.");
  const owner=lease(`queue:${queueId}`,60_000);
  if(!owner) throw new Error("An operation is already running on this queue.");
  try {
    audit("membership.attempt",`${queueId}: ${userKey}; ${login ? "login" : "logout"}`);
    try {
      await provider().membership(queueId,userKey,login);
      const present=(await provider().members(queueId)).some(m=>m.userKey===userKey);
      const verified=present===login;
      audit("membership.result",`${queueId}: ${userKey}; ${verified ? "verified" : "unconfirmed"}`);
      return { verified, present };
    } catch(error) { audit("membership.uncertain",`${queueId}: ${userKey}; inspect roster before retrying`); throw error; }
  } finally { release(`queue:${queueId}`,owner); }
}
