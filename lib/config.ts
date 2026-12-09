import { accountState } from "./account";
import { list } from "./db";
// Accept APP_URL without a scheme (e.g. a bare Netlify hostname) and assume HTTPS.
function appOrigin() {
    const raw = process.env.APP_URL?.trim() || "http://localhost:3000";
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).origin;
}
export async function config() {
    const mode = process.env.GOTO_MODE === "live" ? "live" as const : "demo" as const;
    const account = process.env.GOTO_ACCOUNT_KEY || (mode === "live" ? (await accountState()).selected : "");
    const envAllowlist = (process.env.GOTO_ALLOWED_QUEUE_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
    // Queues enabled from the app's Queues screen; stored per mode/account so no env edits are needed.
    const allowlist = [...new Set([...envAllowlist,...(await list<{id:string}>("allowed-queues")).map(r=>r.id)])];
    return { mode, account, allowlist, writes: process.env.GOTO_ENABLE_WRITES === "true", origin: appOrigin(), timezone: "America/New_York" };
}
export async function assertWritable(queueId: string) {
    const c = (await config());
    if (c.mode === "live" && (!c.writes || !c.account || !(c.allowlist.includes("*") || c.allowlist.includes(queueId)))) {
        throw new Error("Live changes are disabled or this queue ID is outside GOTO_ALLOWED_QUEUE_IDS (use * to allow every queue).");
    }
}
