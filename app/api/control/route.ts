import { actionConfirmation, queueAction, queueActionLabels } from "@/lib/queue-actions";
import { settingsChange } from "@/lib/settings-change";
import { resolveMemberNames } from "@/lib/member-names";
import {
  notifyAdministrators,
  notificationNotice,
  sameSchedule,
  scheduleSummary,
} from "@/lib/notifications";
import { enqueueManual, type Job } from "@/lib/cloud-scheduler";
import { netlifyRuntime } from "@/lib/cloud-store";
import { integrationOwner } from "@/lib/integration-owner";
import { config, assertWritable } from "@/lib/config";
import { guard, body, errorResponse } from "@/lib/security";
import { provider, connectionInfo, collection, gotoRequest } from "@/lib/goto";
import { audit, audits, get, put, remove, schedules, list } from "@/lib/db";
import { preview, execute, changeMember, runs } from "@/lib/operations";
import { validateSchedule, schedulesConflict, easternParts } from "@/lib/schedule";
import { analyze, demoReport } from "@/lib/evidence";
import type { Evidence, Plan } from "@/lib/types";
import { authProvider } from "@/lib/supabase";
export async function GET(request: Request) {
  try {
    const operator = await guard(request);
    const c = await config(),
      p = await provider();
    const connection =
      c.mode === "demo" ? { connected: false, scopes: [] } : await connectionInfo();
    let readError: string | undefined;
    let queues = await p.queues().catch((error) => {
      if (connection.connected)
        readError = error instanceof Error ? error.message : "GoTo queue discovery failed.";
      return [];
    });
    queues = queues.sort((a, b) => a.extensionNumber.localeCompare(b.extensionNumber));
    const requested = new URL(request.url).searchParams.get("queue");
    const selected =
      queues.find((q) => q.id === requested) ||
      queues.find((q) => q.extensionNumber === "180") ||
      queues[0];
    const members = selected
      ? await p.members(selected.id).catch((error) => {
          readError = error instanceof Error ? error.message : "GoTo roster retrieval failed.";
          return [];
        })
      : [];
    const roster = await resolveMemberNames(members);
    return Response.json(
      {
        mode: c.mode,
        canManageGoTo: integrationOwner(operator.id),
        authProvider: authProvider(),
        operator,
        queues,
        selected,
        members: roster.members,
        nameWarning: roster.warning,
        readError,
        schedules: await schedules(),
        runs: (await runs()).slice(0, 30),
        jobs: (await list<Job>("jobs")).slice(0, 30),
        audit: await audits(),
        evidence: (await list<Evidence[]>("evidence")).flat(),
        worker: await get("meta", "worker"),
        connection,
        writes: c.writes,
        scheduler: {
          enabled: process.env.QUEUE_WORKER_ENABLED === "true",
          writesEnabled: c.writes,
          accountSelected: !!c.account,
          mode: c.mode,
          allowlist: c.allowlist,
        },
        allowlist: c.allowlist,
        oauthConfigured: !!(
          process.env.GOTO_CLIENT_ID &&
          process.env.GOTO_CLIENT_SECRET &&
          process.env.TOKEN_ENCRYPTION_KEY
        ),
        timezone: c.timezone,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request) {
  try {
    const operator = await guard(request, true);
    const b = await body(request);
    const text = (key: string) => {
      const v = b[key];
      if (typeof v !== "string" || !v || v.length > 300) throw new Error(`Invalid ${key}.`);
      return v;
    };
    switch (b.action) {
      case "preview":
        return Response.json(
          await preview(text("queueId"), undefined, {
            queueAction: b.queueAction as import("@/lib/queue-actions").QueueAction,
            userKeys: b.userKeys as string[],
            excludedUserKeys: b.excludedUserKeys as string[],
          }),
        );
      case "execute": {
        const id = text("planId"),
          plan = await get<Plan>("plans", id);
        if (
          !plan ||
          (b.confirmation !== actionConfirmation(plan, plan.queue.extensionNumber) &&
            (plan.queueAction || b.confirmation !== `RESET ${plan.queue.extensionNumber}`))
        )
          throw new Error("Type the reset confirmation exactly.");
        if (netlifyRuntime())
          return Response.json(await enqueueManual(plan, `operator:${operator.id}`), {
            status: 202,
          });
        return Response.json(await execute(id, `operator:${operator.id}`));
      }
      case "member": {
        if (typeof b.login !== "boolean") throw new Error("Specify login or logout.");
        return Response.json(await changeMember(text("queueId"), text("userKey"), b.login));
      }
      case "schedule": {
        return await settingsChange(async () => {
          const schedule = validateSchedule(b.schedule);
          const previous = await get<import("@/lib/types").Schedule>("schedules", schedule.id);
          const now = easternParts(new Date());
          if (
            schedule.enabled &&
            schedule.date &&
            (schedule.date < now.date || (schedule.date === now.date && schedule.time <= now.time))
          )
            throw new Error("Choose a future one-time date/time, or leave the schedule off.");
          if ((await schedules()).some((other) => schedulesConflict(schedule, other)))
            throw new Error(
              "A conflicting action already targets this queue at that time. Choose a different time or disable the other schedule.",
            );
          const queues = await (await provider()).queues();
          for (const id of schedule.queueIds)
            if (!queues.some((q) => q.id === id))
              throw new Error("Schedule queue is not in this account.");
          if (schedule.enabled) for (const id of schedule.queueIds) await assertWritable(id);
          await put("schedules", schedule.id, schedule);
          await audit(
            "schedule.updated",
            `${schedule.label}: ${queueActionLabels[queueAction(schedule)]}; agents ${(schedule.userKeys || []).join(",") || "current roster"}; exceptions ${(schedule.excludedUserKeys || []).join(",") || "none"}; ${schedule.time} Eastern; ${schedule.enabled ? "enabled" : "disabled"}; days ${schedule.days.join(",")}; queues ${schedule.queueIds.join(",")}`,
          );
          const mail = sameSchedule(previous, schedule)
            ? undefined
            : await notifyAdministrators(
                previous ? "Agent schedule updated" : "Agent schedule created",
                `${previous ? `Previous settings:\n${scheduleSummary(previous, queues)}\n\n` : ""}Current settings:\n${scheduleSummary(schedule, queues)}`,
                operator,
              );
          return Response.json({ ...schedule, notification: notificationNotice(mail) });
        });
      }
      case "queue-access": {
        return await settingsChange(async () => {
          if (
            typeof b.allowed !== "boolean" ||
            !Array.isArray(b.queueIds) ||
            !b.queueIds.length ||
            b.queueIds.length > 500 ||
            b.queueIds.some((x: unknown) => typeof x !== "string")
          )
            throw new Error("Invalid queue selection.");
          const queues = await (await provider()).queues();
          const chosen = queues.filter((q) => (b.queueIds as string[]).includes(q.id));
          const before = await config();
          for (const q of chosen) {
            if (b.allowed)
              await put("allowed-queues", q.id, {
                id: q.id,
                name: q.name,
                by: operator.id,
                at: new Date().toISOString(),
              });
            else await remove("allowed-queues", q.id);
          }
          await audit(
            "queue.access",
            `${b.allowed ? "allowed" : "blocked"} ${chosen.length} queue(s): ${chosen.map((q) => `${q.name} (${q.extensionNumber})`).join(", ")}`.slice(
              0,
              1500,
            ),
          );
          const after = await config();
          const allowed = (c: typeof after, id: string) =>
            c.allowlist.includes("*") || c.allowlist.includes(id);
          const changed = chosen.filter((q) => allowed(before, q.id) !== allowed(after, q.id));
          const mail = changed.length
            ? await notifyAdministrators(
                `Queue automation access ${b.allowed ? "enabled" : "disabled"}`,
                `${changed.length} queue(s) ${b.allowed ? "allowed" : "blocked"} in this application:\n${changed.map((q) => `${q.name} (ext ${q.extensionNumber})`).join("\n")}`,
                operator,
              )
            : undefined;
          return Response.json({ changed: changed.length, notification: notificationNotice(mail) });
        });
      }
      case "schedule-delete": {
        return await settingsChange(async () => {
          const id = text("id");
          const previous = await get<import("@/lib/types").Schedule>("schedules", id);
          await remove("schedules", id);
          await audit("schedule.deleted", id);
          const mail = previous
            ? await notifyAdministrators(
                "Agent schedule removed",
                scheduleSummary(previous, await (await provider()).queues().catch(() => [])),
                operator,
              )
            : undefined;
          return Response.json({ ok: true, notification: notificationNotice(mail) });
        });
      }
      case "demo-restore": {
        if ((await config()).mode !== "demo") throw new Error("Demo action only.");
        const { demoMembers } = await import("@/lib/goto");
        await put("demo", "members", demoMembers);
        await audit("demo.restored", "Simulated roster restored.");
        return Response.json({ ok: true });
      }
      case "report-sample": {
        if ((await config()).mode !== "demo") throw new Error("Demo action only.");
        const report = demoReport(),
          evidence = analyze(report);
        await put("evidence", report.conversationSpaceId, evidence);
        return Response.json(evidence);
      }
      case "report-import":
      case "report-fetch": {
        if (b.action === "report-fetch" && (await config()).mode !== "live")
          throw new Error("Connect GoTo in live mode to fetch reports.");
        const report =
          b.action === "report-fetch"
            ? await gotoRequest<Record<string, unknown>>(
                `/call-events-report/v1/reports/${encodeURIComponent(text("conversationSpaceId"))}`,
              )
            : (b.report as Record<string, unknown>);
        if ((await config()).mode === "live" && report?.accountKey !== (await config()).account)
          throw new Error("Report does not belong to the configured account.");
        const evidence = analyze(report);
        await put("evidence", String(report.conversationSpaceId), evidence);
        await audit(
          "report.analyzed",
          `${report.conversationSpaceId}: ${evidence.length} participant observations`,
        );
        return Response.json(evidence);
      }
      case "support": {
        if ((await config()).mode === "demo")
          return Response.json({
            devices: [
              {
                id: "demo-device",
                name: "Sample desk phone",
                modelName: "Yealink (sample)",
                assignedUserKey: "demo-andrew",
                macAddress: "Demo data",
              },
            ],
            users: [],
            note: "Demo inventory. Auto-answer configuration is not exposed by this API.",
          });
        const c = await config();
        const devices = await collection<Record<string, unknown>>(
          `/voice-admin/v1/devices?accountKey=${encodeURIComponent(c.account)}&pageSize=100`,
        );
        return Response.json({
          devices: devices.map(({ id, name, modelName, assignedUserKey, macAddress }) => ({
            id,
            name,
            modelName,
            assignedUserKey,
            macAddress,
          })),
          note: "Read-only inventory. A device appearing here does not establish its auto-answer setting.",
        });
      }
      case "find-me": {
        if ((await config()).mode !== "live")
          return Response.json({
            demo: true,
            note: "Connect GoTo to inspect an extension's routing. No routing changes are made.",
          });
        return Response.json(
          await gotoRequest(
            `/voice-admin/v1/extensions/${encodeURIComponent(text("extensionId"))}/find-me-follow-me`,
          ),
        );
      }
      default:
        throw new Error("Unknown action.");
    }
  } catch (error) {
    return errorResponse(error);
  }
}
