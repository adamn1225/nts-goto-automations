import { queueAction, queueActionLabels } from "./queue-actions";
import { audit } from "./db";
import { config } from "./config";
import { listOperators, type Operator } from "./supabase";
import { emailBody, sendEmail, type MailResult } from "./mail";
import type { Queue, Schedule } from "./types";
export function scheduleSummary(s: Schedule, queues: Queue[]) {
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return `${s.label}\nAction: ${queueActionLabels[queueAction(s)]}\nTarget agents: ${(s.userKeys || []).join(", ") || "Current roster"}\nExcluded agents: ${(s.excludedUserKeys || []).join(", ") || "None"}\nDate: ${s.date || "Weekly recurrence"}\nStatus: ${s.enabled ? "Enabled" : "Disabled"}\nTime: ${s.time} America/New_York\nDays: ${[
    ...s.days,
  ]
    .sort()
    .map((d) => days[d])
    .join(", ")}\nQueues: ${
    s.queueIds
      .map((id) => {
        const q = queues.find((q) => q.id === id);
        return q ? `${q.name} (ext ${q.extensionNumber})` : id;
      })
      .join(", ") || "None"
  }`;
}
export async function notifyAdministrators(
  title: string,
  detail: string,
  actor: Operator,
): Promise<MailResult | undefined> {
  try {
    const c = await config();
    if (c.mode !== "live") return;
    const to = (await listOperators())
      .filter((o) => o.enabled && o.role === "administrator")
      .map((o) => o.email)
      .filter(Boolean);
    const time = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      dateStyle: "full",
      timeStyle: "long",
    }).format(new Date());
    const text = `${detail}\n\nTriggered by: ${actor.label}\nTime: ${time}\n\nOpen Queue Operations: ${c.origin}\n\nQueue access controls what this application may change. It does not change GoTo's incoming-call routing or ring strategy.`;
    const result = await sendEmail({
      to,
      subject: `NTS Queue Operations: ${title}`,
      text,
      html: emailBody(title, text),
    });
    await audit(
      `email.${result.status}`,
      `${title}; ${result.detail || (result.status === "accepted" ? "SendGrid request accepted; delivery is tracked by SendGrid." : result.status.replaceAll("_", " "))}${result.messageId ? `; message ${result.messageId}` : ""}`,
    );
    return result;
  } catch {
    await audit(
      "email.failed",
      `${title}; operation saved, but notification could not be prepared.`,
    ).catch(() => {});
    return {
      status: "failed",
      detail: "The change was saved, but the notification could not be prepared.",
    };
  }
}
// Run-result emails are off unless NOTIFY_RUN_RESULTS=true; they are never sent for settings changes.
export async function notifyRunResult(title: string, detail: string) {
  if (process.env.NOTIFY_RUN_RESULTS !== "true") return;
  await notifyAdministrators(title, detail, {
    id: "scheduler",
    label: "Scheduled automation",
    role: "administrator",
  });
}
