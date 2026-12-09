import { config } from "./config";
import { connectionInfo, gotoRequest } from "./goto";
export type HistoryRow = {
    id: string;
    started: string;
    ended?: string;
    direction?: string;
    outcome?: string;
    caller?: string;
    people: string[];
    queue?: string;
    queueId?: string;
    waitSeconds?: number;
    ringSeconds?: number;
    durationSeconds?: number;
    conversationIds: string[];
};
export function historyWindow(start: string | null, end: string | null) { const a = Date.parse(start || ""), b = Date.parse(end || ""); if (!Number.isFinite(a) || !Number.isFinite(b) || a >= b || b - a > 31 * 86400000)
    throw new Error("Choose a valid time range of up to 31 days."); return { startTime: new Date(a).toISOString(), endTime: new Date(b).toISOString() }; }
export async function requireHistoryScope(scope: string) { if (!(await connectionInfo()).scopes.includes(scope))
    throw new Error(`Reconnect GoTo with ${scope} enabled on the OAuth client. Current authorization does not include it.`); }
type Summary = {
    conversationSpaceId: string;
    accountKey: string;
    callCreated: string;
    callEnded?: string;
    direction?: string;
    callerOutcome?: string;
    caller?: {
        name?: string;
        number?: string;
    };
    participants?: {
        name?: string;
        number?: string;
    }[];
};
type QueueVisit = {
    startTime: string;
    conversationSpaceIds?: string[];
    callOutcome?: string;
    direction?: string;
    caller?: {
        name?: string;
        number?: string;
    };
    agent?: {
        name?: string;
    };
    queue?: {
        id?: string;
        name?: string;
    };
    waitTime?: number;
    agentRingTime?: number;
    duration?: number;
};
export function summaryRow(s: Summary): HistoryRow { return { id: s.conversationSpaceId, started: s.callCreated, ended: s.callEnded, direction: s.direction, outcome: s.callerOutcome, caller: [s.caller?.name, s.caller?.number].filter(Boolean).join(" · "), people: (s.participants || []).map(p => p.name || p.number || "Unknown participant"), conversationIds: [s.conversationSpaceId] }; }
export function queueRow(q: QueueVisit, index: number): HistoryRow { return { id: `${q.queue?.id}:${q.startTime}:${q.conversationSpaceIds?.join(":")}:${index}`, started: q.startTime, direction: q.direction, outcome: q.callOutcome, caller: [q.caller?.name, q.caller?.number].filter(Boolean).join(" · "), people: q.agent?.name ? [q.agent.name] : [], queue: q.queue?.name, queueId: q.queue?.id, waitSeconds: q.waitTime, ringSeconds: q.agentRingTime, durationSeconds: q.duration, conversationIds: q.conversationSpaceIds || [] }; }
export async function history(params: URLSearchParams) {
    const source = params.get("source") === "queues" ? "queues" : "calls", window = historyWindow(params.get("start"), params.get("end"));
    const marker = params.get("marker") || undefined;
    if (marker && marker.length > 4000)
        throw new Error("Invalid page marker.");
    if ((await config()).mode !== "live")
        return { rows: [] as HistoryRow[], notice: "Demo mode: no real call history is requested.", retrievedAt: new Date().toISOString() };
    const account = (await config()).account;
    if (!account)
        throw new Error("Select a connected GoTo account first.");
    if (source === "calls") {
        (await requireHistoryScope("cr.v1.read"));
        const query = new URLSearchParams({ ...window, accountKey: account, pageSize: "100", ...(marker ? { pageMarker: marker } : {}) });
        const page = await gotoRequest<{
            items: Summary[];
            nextPageMarker?: string;
        }>(`/call-events-report/v1/report-summaries?${query}`);
        if (!Array.isArray(page.items))
            throw new Error("Unexpected call summary response.");
        if (page.items.some(s => s.accountKey !== account))
            throw new Error("Call summaries do not match the selected account.");
        return { rows: page.items.map(summaryRow), nextPageMarker: page.nextPageMarker, notice: "Completed conversations only. Recent calls can appear after processing. This is not a count of queue visits.", retrievedAt: new Date().toISOString() };
    }
    (await requireHistoryScope("queue-caller.v1.read"));
    const queueId = params.get("queueId");
    const page = await gotoRequest<{
        items: QueueVisit[];
        nextPageMarker?: string;
    }>(`/contact-center-analytics/v1/accounts/${encodeURIComponent(account)}/queue-caller-details`, { method: "POST", body: JSON.stringify({ ...window, pageSize: 100, ...(queueId ? { queueIds: [queueId] } : {}), ...(marker ? { pageMarker: marker } : {}) }) });
    if (!Array.isArray(page.items))
        throw new Error("Unexpected queue history response.");
    return { rows: page.items.map(queueRow), nextPageMarker: page.nextPageMarker, notice: "Queue visits, not unique calls. Historical analytics can be delayed; requires the appropriate Contact Center entitlement. Queue ring time is in whole seconds and does not prove auto answer.", retrievedAt: new Date().toISOString() };
}
