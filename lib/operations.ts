import {queueAction,queueActionLabels,validateQueueActionOptions,type QueueActionOptions} from "./queue-actions";
import { randomUUID } from "node:crypto";
import { assertWritable, config } from "./config";
import { audit, get, put, list, lease, release } from "./db";
import { provider, type QueueProvider } from "./goto";
import type { Plan, Run } from "./types";
import {resolveMemberNames} from "./member-names";
export async function preview(queueId: string, p?: QueueProvider,options:QueueActionOptions={}): Promise<Plan> {
    p ||= await provider();
    const queue = (await p.queues()).find(q => q.id === queueId);
    if (!queue)
        throw new Error("Queue not found in the selected account.");
    const selected=validateQueueActionOptions(options),action=queueAction(selected);
    const current=await p.members(queueId);
    const targets=action==="login_selected"?selected.userKeys!.map(userKey=>current.find(m=>m.userKey===userKey)||{userKey}):current.filter(m=>action==="logout_all"?!selected.excludedUserKeys!.includes(m.userKey):selected.userKeys!.includes(m.userKey));
    const roster=await resolveMemberNames(targets);
    const plan: Plan = { ...selected,id: randomUUID(), queue, members: roster.members, nameWarning:roster.warning, mode: (await config()).mode, account: (await config()).account, expiresAt: Date.now() + 120000 };
    (await put("plans", plan.id, plan));
    (await audit("agents.preview", `${queueActionLabels[action]}; ${queue.name}: ${plan.members.length} users; plan ${plan.id}`));
    return plan;
}
export async function execute(planId: string, actor: string, p?: QueueProvider) {
    p ||= await provider();
    const plan = (await get<Plan>("plans", planId));
    if (!plan || plan.expiresAt < Date.now() || plan.mode !== (await config()).mode || plan.account !== (await config()).account)
        throw new Error("Preview expired. Refresh the roster and preview again.");
    const login=queueAction(plan)==="login_selected";
    (await assertWritable(plan.queue.id));
    const owner = (await lease(`queue:${plan.queue.id}`, 600000));
    if (!owner)
        throw new Error("This queue already has an operation in progress.");
    try {
        // A plan is single use across processes. Persist its run before any remote mutation.
        if ((await get<Run>("runs", planId)))
            throw new Error("This preview has already been executed. Check its run history.");
        const run: Run = { queueAction:queueAction(plan),userKeys:plan.userKeys,excludedUserKeys:plan.excludedUserKeys,id: planId, queueId: plan.queue.id, queueName: plan.queue.name, createdAt: new Date().toISOString(), actor, mode: (await config()).mode, status: "running", outcomes: plan.members.map(m => ({ userKey: m.userKey,name:m.name, status: "pending" })) };
        (await put("runs", run.id, run));
        (await audit("agents.started", `${queueActionLabels[queueAction(plan)]}; ${run.id}: ${run.outcomes.length} users; ${actor}`));
        try {
            // Only the approved snapshot is touched. New arrivals are left alone.
            const current = new Set((await p.members(plan.queue.id)).map(m => m.userKey));
            // Bound the run duration so the per-queue lease cannot expire while we mutate.
            const deadline = Date.now() + 480000;
            for (const item of run.outcomes) {
                if (Date.now() > deadline) {
                    item.status = "uncertain";
                    item.detail = "Run deadline reached; no request sent.";
                    continue;
                }
                if (current.has(item.userKey)===login) {
                    item.status = login?"already_in":"already_out";
                    continue;
                }
                item.status = "attempting";
                (await put("runs", run.id, run));
                (await audit(login?"login.attempt":"logout.attempt", `${run.id}: ${item.userKey}`));
                try {
                    await p.membership(plan.queue.id, item.userKey, login);
                    const stillIn = (await p.members(plan.queue.id)).some(m => m.userKey === item.userKey);
                    item.status = login?(stillIn?"verified_in":"still_logged_out"):(stillIn?"still_logged_in":"verified_out");
                    item.detail = login?(stillIn?"Present in the post-request roster.":"Not present after login request; no automatic retry."):(stillIn ? "Present after request; may have logged back in. No automatic retry." : "Absent in the post-request roster.");
                }
                catch (error) {
                    item.status = "uncertain";
                    item.detail = error instanceof Error ? error.message : "Request outcome unknown.";
                    // Never repeat a possibly completed logout: the user may have rejoined.
                }
                (await put("runs", run.id, run));
                (await audit(login?"login.result":"logout.result", `${run.id}: ${item.userKey} ${item.status}${item.detail ? `; ${item.detail}` : ""}`));
            }
            run.status = run.outcomes.every(o => ["verified_out", "already_out","verified_in","already_in"].includes(o.status)) ? "complete" : "partial";
        }
        catch (error) {
            run.status = "partial";
            for (const item of run.outcomes.filter(o => o.status === "pending" || o.status === "attempting")) {
                item.status = "uncertain";
                item.detail = error instanceof Error ? error.message : "Roster check failed.";
            }
        }
        run.finishedAt = new Date().toISOString();
        (await put("runs", run.id, run));
        (await audit("agents.finished", `${run.id}: ${run.status}`));
        return run;
    }
    finally {
        (await release(`queue:${plan.queue.id}`, owner));
    }
}
export async function runs() {
    const result = (await list<Run>("runs"));
    for (const run of result)
        if (run.status === "running" && Date.now() - Date.parse(run.createdAt) > 600000) {
            run.status = "interrupted";
            for (const item of run.outcomes.filter(o => ["pending", "attempting"].includes(o.status))) {
                item.status = "uncertain";
                item.detail = "Process interrupted. Inspect current roster before starting a new preview.";
            }
            (await put("runs", run.id, run));
        }
    return result;
}
export async function changeMember(queueId: string, userKey: string, login: boolean) {
    (await assertWritable(queueId));
    if (!(await (await provider()).queues()).some(q => q.id === queueId))
        throw new Error("Queue not found in selected account.");
    const owner = (await lease(`queue:${queueId}`, 60000));
    if (!owner)
        throw new Error("An operation is already running on this queue.");
    try {
        (await audit("membership.attempt", `${queueId}: ${userKey}; ${login ? "login" : "logout"}`));
        try {
            await (await provider()).membership(queueId, userKey, login);
            const present = (await (await provider()).members(queueId)).some(m => m.userKey === userKey);
            const verified = present === login;
            (await audit("membership.result", `${queueId}: ${userKey}; ${verified ? "verified" : "unconfirmed"}`));
            return { verified, present };
        }
        catch (error) {
            (await audit("membership.uncertain", `${queueId}: ${userKey}; inspect roster before retrying`));
            throw error;
        }
    }
    finally {
        (await release(`queue:${queueId}`, owner));
    }
}
