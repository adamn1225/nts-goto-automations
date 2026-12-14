export type RingObservation = {
  key: string;
  name: string;
  ringingAt?: string;
  connectedAt?: string;
  delayMs?: number;
};
export type CallRings = {
  conversationSpaceId: string;
  startedAt?: string;
  participants: RingObservation[];
  error?: string;
};
export type AgentRings = {
  key: string;
  name: string;
  offered: number;
  answered: number;
  answerRate: number;
  contested: number;
  contestedWon: number;
  expectedWins: number;
  winShare: number;
  winRatio: number;
  medianWinMs?: number;
  flag: "review" | "watch" | "none";
  reasons: string[];
};
export type RingSummary = {
  agents: AgentRings[];
  conversations: number;
  contested: number;
  unreadable: number;
};

// Agents who all start ringing within this window are racing each other for the call.
// Ring-all queues start every phone together; sequential queues are seconds apart.
export const SIMULTANEOUS_MS = 3000;
export const MIN_CONTESTED = 8;

export function evenSample<T>(items: T[], n: number): T[] {
  if (n <= 0) return [];
  if (items.length <= n) return [...items];
  return Array.from({ length: n }, (_, i) => items[Math.floor((i * items.length) / n)]);
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b),
    mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const time = (iso?: string) => (iso ? Date.parse(iso) : NaN);
const round = (n: number, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;

// One agent can ring on several devices at once. Keep the leg that connected, else the first ring.
function perAgent(participants: RingObservation[]) {
  const byKey = new Map<string, RingObservation>();
  for (const p of participants) {
    if (!p.key || !Number.isFinite(time(p.ringingAt))) continue;
    const current = byKey.get(p.key);
    const better =
      !current ||
      (p.connectedAt && !current.connectedAt) ||
      (p.connectedAt && current.connectedAt && time(p.connectedAt) < time(current.connectedAt));
    if (better) byKey.set(p.key, p);
  }
  return [...byKey.values()];
}

export function summarizeRings(calls: CallRings[]): RingSummary {
  const stats = new Map<
    string,
    {
      name: string;
      offered: number;
      answered: number;
      contested: number;
      won: number;
      expected: number;
      winDelays: number[];
    }
  >();
  const stat = (p: RingObservation) => {
    const s = stats.get(p.key) || {
      name: p.name,
      offered: 0,
      answered: 0,
      contested: 0,
      won: 0,
      expected: 0,
      winDelays: [],
    };
    stats.set(p.key, s);
    return s;
  };
  let conversations = 0,
    contested = 0,
    unreadable = 0;
  for (const call of calls) {
    const offered = call.error ? [] : perAgent(call.participants);
    if (!offered.length) {
      unreadable++;
      continue;
    }
    conversations++;
    for (const p of offered) {
      const s = stat(p);
      s.offered++;
      if (p.connectedAt) s.answered++;
    }
    const winner = offered
      .filter((p) => Number.isFinite(time(p.connectedAt)))
      .sort((a, b) => time(a.connectedAt) - time(b.connectedAt))[0];
    if (!winner) continue;
    if (winner.delayMs !== undefined) stat(winner).winDelays.push(winner.delayMs);
    const group = offered.filter(
      (p) => Math.abs(time(p.ringingAt) - time(winner.ringingAt)) <= SIMULTANEOUS_MS,
    );
    if (group.length < 2) continue;
    contested++;
    for (const p of group) {
      const s = stat(p);
      s.contested++;
      s.expected += 1 / group.length;
    }
    stat(winner).won++;
  }
  const agents: AgentRings[] = [...stats].map(([key, s]) => {
    const share = s.contested ? s.won / s.contested : 0;
    const ratio = s.expected ? s.won / s.expected : 0;
    const reasons: string[] = [];
    let flag: AgentRings["flag"] = "none";
    if (s.contested >= MIN_CONTESTED) {
      const detail = `won ${s.won} of ${s.contested} calls that rang several agents at once (${Math.round(share * 100)}%), about ${round(ratio, 1)}× the ${Math.round((s.expected / s.contested) * 100)}% expected by chance`;
      if (share >= 0.5 && ratio >= 2.5) {
        flag = "review";
        reasons.push(detail);
      } else if (share >= 0.35 && ratio >= 1.8) {
        flag = "watch";
        reasons.push(detail);
      }
    }
    return {
      key,
      name: s.name,
      offered: s.offered,
      answered: s.answered,
      answerRate: s.offered ? Math.round((s.answered / s.offered) * 100) : 0,
      contested: s.contested,
      contestedWon: s.won,
      expectedWins: round(s.expected, 1),
      winShare: Math.round(share * 100),
      winRatio: round(ratio, 1),
      medianWinMs: s.winDelays.length ? Math.round(median(s.winDelays)) : undefined,
      flag,
      reasons,
    };
  });
  const order = { review: 0, watch: 1, none: 2 };
  agents.sort(
    (a, b) => order[a.flag] - order[b.flag] || b.winRatio - a.winRatio || b.contested - a.contested,
  );
  return { agents, conversations, contested, unreadable };
}
