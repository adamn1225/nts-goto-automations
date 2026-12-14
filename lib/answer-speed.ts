import { config } from "./config";
import { gotoRequest } from "./goto";
import { historyWindow, requireHistoryScope } from "./history";
import { analyze } from "./evidence";
import {
  pickAgentTiming,
  TIMING_BATCH,
  type AgentRef,
  type CallRef,
  type CallTiming,
} from "./answer-timing";
import { evenSample, type CallRings } from "./ring-race";

export type Visit = {
  startTime?: string;
  conversationSpaceIds?: string[];
  callOutcome?: string;
  agent?: { id?: string; userKey?: string; name?: string };
  agentRingTime?: number;
};
export type AgentSpeed = {
  key: string;
  name: string;
  agentId?: string;
  userKey?: string;
  calls: number;
  medianSeconds: number;
  meanSeconds: number;
  fastestSeconds: number;
  spreadSeconds: number;
  pctUnder1s: number;
  pctUnder2s: number;
  flag: "review" | "watch" | "none";
  reasons: string[];
  recent: CallRef[];
};
export type AnswerSpeedReport = {
  agents: AgentSpeed[];
  sample: CallRef[];
  totalVisits: number;
  usedVisits: number;
  peerMedianSeconds: number;
  outcomes: Record<string, number>;
  truncated: boolean;
  retrievedAt: string;
};

export const MIN_CALLS = 10;
const UNANSWERED = /abandon|miss|no.?answer|unanswer|voicemail|timeout|busy|reject/i;
const PAGE_SIZE = 500;
const MAX_PAGES = 40;
const RECENT_CALLS = 50;
const SAMPLE_CALLS = 200;
const TIMING_CONCURRENCY = 5;
const ID = /^[A-Za-z0-9_.:-]{1,128}$/;

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b),
    mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const round = (n: number, digits = 1) => Math.round(n * 10 ** digits) / 10 ** digits;

// Ring times are whole seconds from GoTo, so "under 1s" means a reported 0s.
export function summarizeAnswerSpeed(
  visits: Visit[],
  minCalls = MIN_CALLS,
): Omit<AnswerSpeedReport, "truncated" | "retrievedAt"> {
  const outcomes: Record<string, number> = {};
  const byAgent = new Map<
    string,
    { name: string; agentId?: string; userKey?: string; times: number[]; recent: CallRef[] }
  >();
  let used = 0;
  const all: CallRef[] = [];
  for (const v of visits) {
    const outcome = v.callOutcome || "UNKNOWN";
    outcomes[outcome] = (outcomes[outcome] || 0) + 1;
    const name = v.agent?.name?.trim();
    if (!name || !Number.isFinite(v.agentRingTime) || (v.agentRingTime as number) < 0) continue;
    if (UNANSWERED.test(outcome)) continue;
    const key = v.agent?.id || v.agent?.userKey || name;
    const entry = byAgent.get(key) || {
      name,
      agentId: v.agent?.id,
      userKey: v.agent?.userKey,
      times: [],
      recent: [],
    };
    entry.times.push(v.agentRingTime as number);
    const ids = (v.conversationSpaceIds || []).filter((id) => ID.test(id)).slice(0, 3);
    if (ids.length) {
      const ref = {
        conversationSpaceIds: ids,
        startedAt: v.startTime,
        ringSeconds: v.agentRingTime,
      };
      entry.recent.push(ref);
      all.push(ref);
    }
    byAgent.set(key, entry);
    used++;
  }
  const agents: AgentSpeed[] = [...byAgent].map(
    ([key, { name, agentId, userKey, times, recent }]) => {
      const mean = times.reduce((a, b) => a + b, 0) / times.length;
      const spread = Math.sqrt(times.reduce((a, t) => a + (t - mean) ** 2, 0) / times.length);
      const pct1 = (times.filter((t) => t < 1).length / times.length) * 100;
      const pct2 = (times.filter((t) => t <= 2).length / times.length) * 100;
      const med = median(times);
      const reasons: string[] = [];
      let flag: AgentSpeed["flag"] = "none";
      if (times.length >= minCalls) {
        if (pct1 >= 50) {
          flag = "review";
          reasons.push(`${round(pct1, 0)}% of answers reported 0s`);
        } else if (pct2 >= 60) {
          flag = "watch";
          reasons.push(`${round(pct2, 0)}% of answers within 2s`);
        }
        if (spread <= 0.6 && med <= 2) {
          if (flag === "none") flag = "watch";
          reasons.push("almost identical answer time every call");
        }
      }
      return {
        key,
        name,
        agentId,
        userKey,
        calls: times.length,
        medianSeconds: round(med),
        meanSeconds: round(mean),
        fastestSeconds: Math.min(...times),
        spreadSeconds: round(spread),
        pctUnder1s: round(pct1, 0),
        pctUnder2s: round(pct2, 0),
        flag,
        reasons,
        recent: recent
          .sort(
            (a, b) => (Date.parse(b.startedAt || "") || 0) - (Date.parse(a.startedAt || "") || 0),
          )
          .slice(0, RECENT_CALLS),
      };
    },
  );
  const order = { review: 0, watch: 1, none: 2 };
  agents.sort(
    (a, b) =>
      order[a.flag] - order[b.flag] ||
      b.pctUnder1s - a.pctUnder1s ||
      a.medianSeconds - b.medianSeconds,
  );
  const peers = agents.filter((a) => a.calls >= minCalls).map((a) => a.medianSeconds);
  return {
    agents,
    sample: evenSample(
      all.sort(
        (a, b) => (Date.parse(a.startedAt || "") || 0) - (Date.parse(b.startedAt || "") || 0),
      ),
      SAMPLE_CALLS,
    ),
    totalVisits: visits.length,
    usedVisits: used,
    peerMedianSeconds: peers.length ? round(median(peers)) : 0,
    outcomes,
  };
}

export async function answerSpeed(params: URLSearchParams): Promise<AnswerSpeedReport> {
  const window = historyWindow(params.get("start"), params.get("end"));
  const minCalls = Math.min(200, Math.max(1, Number(params.get("minCalls")) || MIN_CALLS));
  if ((await config()).mode !== "live")
    return {
      ...summarizeAnswerSpeed([], minCalls),
      truncated: false,
      retrievedAt: new Date().toISOString(),
    };
  const account = (await config()).account;
  if (!account) throw new Error("Select a connected GoTo account first.");
  await requireHistoryScope("queue-caller.v1.read");
  const queueId = params.get("queueId");
  const visits: Visit[] = [];
  let marker: string | undefined,
    pages = 0,
    truncated = false;
  do {
    const page = await gotoRequest<{ items: Visit[]; nextPageMarker?: string }>(
      `/contact-center-analytics/v1/accounts/${encodeURIComponent(account)}/queue-caller-details`,
      {
        method: "POST",
        body: JSON.stringify({
          ...window,
          pageSize: PAGE_SIZE,
          ...(queueId ? { queueIds: [queueId] } : {}),
          ...(marker ? { pageMarker: marker } : {}),
        }),
      },
    );
    if (!Array.isArray(page.items)) throw new Error("Unexpected queue history response.");
    visits.push(...page.items);
    if (page.nextPageMarker && page.nextPageMarker === marker)
      throw new Error("Provider repeated a page marker. Try a shorter range.");
    marker = page.nextPageMarker;
    if (marker && ++pages >= MAX_PAGES) {
      truncated = true;
      break;
    }
  } while (marker);
  return {
    ...summarizeAnswerSpeed(visits, minCalls),
    truncated,
    retrievedAt: new Date().toISOString(),
  };
}

const text = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : undefined);

async function reportEvidence(id: string, account: string) {
  const report = await gotoRequest<Record<string, unknown>>(
    `/call-events-report/v1/reports/${encodeURIComponent(id)}`,
  );
  if (report?.accountKey !== account)
    throw new Error("Report does not belong to the configured account.");
  return analyze(report);
}

function parseCalls(input: unknown): CallRef[] {
  if (!Array.isArray(input) || !input.length || input.length > TIMING_BATCH)
    throw new Error(`Send 1 to ${TIMING_BATCH} calls at a time.`);
  return input.map((c: { conversationSpaceIds?: unknown }) => {
    const ids = c?.conversationSpaceIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 3 || !ids.every((i) => ID.test(i)))
      throw new Error("Invalid conversation reference.");
    const { startedAt, ringSeconds } = c as CallRef;
    return {
      conversationSpaceIds: ids,
      startedAt: text(startedAt),
      ringSeconds: Number.isFinite(ringSeconds) ? ringSeconds : undefined,
    };
  });
}

async function liveAccount() {
  if ((await config()).mode !== "live")
    throw new Error("Connect GoTo in live mode to read call reports.");
  const account = (await config()).account;
  if (!account) throw new Error("Select a connected GoTo account first.");
  await requireHistoryScope("cr.v1.read");
  return account;
}

async function pool<T, R>(items: T[], work: (item: T) => Promise<R>) {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(TIMING_CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await work(items[i]);
      }
    }),
  );
  return results;
}

async function timeCall(call: CallRef, agent: AgentRef, account: string): Promise<CallTiming> {
  const base = {
    conversationSpaceId: call.conversationSpaceIds[0],
    startedAt: call.startedAt,
    ringSeconds: call.ringSeconds,
    notes: [] as string[],
  };
  let fallback: CallTiming | undefined, error: string | undefined;
  for (const id of call.conversationSpaceIds) {
    try {
      const e = pickAgentTiming(await reportEvidence(id, account), agent);
      if (!e) {
        error ||= "Agent was not found in this report.";
        continue;
      }
      const timing: CallTiming = {
        ...base,
        conversationSpaceId: id,
        ringingAt: e.ringingAt,
        connectedAt: e.connectedAt,
        delayMs: e.delayMs,
        deviceId: e.deviceId,
        notes: e.notes,
      };
      if (timing.delayMs !== undefined) return timing;
      fallback ||= timing;
    } catch (e) {
      error = (e as Error).message;
    }
  }
  return fallback || { ...base, error: error || "No detailed report was returned." };
}

// Exact ringing-to-connected timing for one agent, from each call's detailed event report.
// Callers send small batches so each request stays well inside serverless time limits.
export async function answerTimings(input: Record<string, unknown>) {
  const a = (input.agent || {}) as Record<string, unknown>;
  const agent: AgentRef = { id: text(a.id), userKey: text(a.userKey), name: text(a.name) };
  if (!agent.id && !agent.userKey && !agent.name) throw new Error("Choose an agent to check.");
  const calls = parseCalls(input.calls);
  const account = await liveAccount();
  return { timings: await pool(calls, (call) => timeCall(call, agent, account)) };
}

async function ringCall(call: CallRef, account: string): Promise<CallRings> {
  let error: string | undefined;
  for (const id of call.conversationSpaceIds) {
    try {
      const evidence = await reportEvidence(id, account);
      if (!evidence.length) {
        error ||= "No ringing participants in this report.";
        continue;
      }
      return {
        conversationSpaceId: id,
        startedAt: call.startedAt,
        participants: evidence.map((e) => ({
          key: e.userKey || e.lineId,
          name: e.name,
          ringingAt: e.ringingAt,
          connectedAt: e.connectedAt,
          delayMs: e.delayMs,
        })),
      };
    } catch (e) {
      error = (e as Error).message;
    }
  }
  return {
    conversationSpaceId: call.conversationSpaceIds[0],
    startedAt: call.startedAt,
    participants: [],
    error: error || "No detailed report was returned.",
  };
}

// Everyone who rang on each call, so the client can see who wins when several phones ring at once.
export async function answerRings(input: Record<string, unknown>) {
  const calls = parseCalls(input.calls);
  const account = await liveAccount();
  return { rings: await pool(calls, (call) => ringCall(call, account)) };
}
