import type { Evidence } from "./types";

export type AgentRef = { id?: string; userKey?: string; name?: string };
export type CallRef = { conversationSpaceIds: string[]; startedAt?: string; ringSeconds?: number };
export type CallTiming = {
  conversationSpaceId: string;
  startedAt?: string;
  ringSeconds?: number;
  ringingAt?: string;
  connectedAt?: string;
  delayMs?: number;
  deviceId?: string;
  notes: string[];
  error?: string;
};
export type TimingSummary = {
  count: number;
  medianMs: number;
  meanMs: number;
  fastestMs: number;
  slowestMs: number;
  spreadMs: number;
  pctUnder500: number;
  pctUnder1000: number;
  flag: "review" | "watch" | "none";
  reasons: string[];
};

// Illustrative review boundaries, not validated limits. A person has to notice the ring,
// decide and press a button, so answers well under half a second are worth a closer look.
export const FAST_MS = 500;
export const QUICK_MS = 1000;
export const MIN_TIMED = 5;
export const TIMING_BATCH = 10;

const norm = (s?: string) => (s || "").trim().replace(/\s+/g, " ").toLowerCase();
const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b),
    mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const pct = (part: number, whole: number) => Math.round((part / whole) * 100);

function sameAgent(e: Evidence, agent: AgentRef) {
  if (agent.userKey && e.userKey) return agent.userKey === e.userKey;
  if (agent.id && (agent.id === e.lineId || agent.id === e.participantId)) return true;
  return !!agent.name && norm(agent.name) === norm(e.name);
}

// An agent can have several legs (desk phone and app). Prefer the leg that actually connected.
export function pickAgentTiming(evidence: Evidence[], agent: AgentRef): Evidence | undefined {
  const mine = evidence.filter((e) => sameAgent(e, agent));
  const connected = mine
    .filter((e) => e.delayMs !== undefined)
    .sort((a, b) => Date.parse(a.connectedAt || "") - Date.parse(b.connectedAt || ""));
  return connected[0] || mine[0];
}

export function summarizeTimings(delays: number[]): TimingSummary {
  const times = delays.filter((d) => Number.isFinite(d) && d >= 0);
  if (!times.length)
    return {
      count: 0,
      medianMs: 0,
      meanMs: 0,
      fastestMs: 0,
      slowestMs: 0,
      spreadMs: 0,
      pctUnder500: 0,
      pctUnder1000: 0,
      flag: "none",
      reasons: [],
    };
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const spread = Math.sqrt(times.reduce((a, t) => a + (t - mean) ** 2, 0) / times.length);
  const under500 = pct(times.filter((t) => t < FAST_MS).length, times.length);
  const under1000 = pct(times.filter((t) => t < QUICK_MS).length, times.length);
  const reasons: string[] = [];
  let flag: TimingSummary["flag"] = "none";
  if (times.length >= MIN_TIMED) {
    if (under500 >= 50) {
      flag = "review";
      reasons.push(`${under500}% of answers came in under ${FAST_MS} ms`);
    } else if (under500 >= 20 || under1000 >= 60) {
      flag = "watch";
      reasons.push(
        under500 >= 20
          ? `${under500}% of answers came in under ${FAST_MS} ms`
          : `${under1000}% of answers came in under ${QUICK_MS} ms`,
      );
    }
    if (times.length >= 8 && spread <= 250 && median(times) < 2000) {
      if (flag === "none") flag = "watch";
      reasons.push(`answer delay varied by only ±${Math.round(spread)} ms`);
    }
  }
  return {
    count: times.length,
    medianMs: Math.round(median(times)),
    meanMs: Math.round(mean),
    fastestMs: Math.min(...times),
    slowestMs: Math.max(...times),
    spreadMs: Math.round(spread),
    pctUnder500: under500,
    pctUnder1000: under1000,
    flag,
    reasons,
  };
}
