import { accountState } from "./account";
export function config() {
  const mode = process.env.GOTO_MODE === "live" ? "live" as const : "demo" as const;
  const account = process.env.GOTO_ACCOUNT_KEY || (mode==="live" ? accountState().selected : "");
  const allowlist = (process.env.GOTO_ALLOWED_QUEUE_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
  return { mode, account, allowlist, writes: process.env.GOTO_ENABLE_WRITES === "true", origin: process.env.APP_URL || "http://localhost:3000", timezone: "America/New_York" };
}

export function assertWritable(queueId: string) {
  const c = config();
  if (c.mode === "live" && (!c.writes || !c.account || !c.allowlist.includes(queueId))) {
    throw new Error("Live changes are disabled or this queue ID is outside GOTO_ALLOWED_QUEUE_IDS.");
  }
}
