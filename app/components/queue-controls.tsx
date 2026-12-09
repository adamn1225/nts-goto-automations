"use client";
import { useCallback, useEffect, useState } from "react";
import type { Member, Queue } from "@/lib/types";
import type { QueueActionOptions } from "@/lib/queue-actions";
import { QueueActionFields } from "./queue-action-fields";
type Details = {
  queue: Queue;
  members: Member[];
  nameWarning?: string;
  extension?: Record<string, unknown>;
  extensionError?: string;
  capabilities: { title: string; status: string; detail: string }[];
  scopes: string[];
  mode: string;
};
type Analytics = {
  items?: Record<string, unknown>[];
  rows?: Record<string, unknown>[];
  notice: string;
  retrievedAt: string;
  nextPageMarker?: string;
};
const display = (value: unknown) =>
  value === undefined || value === null
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
const eastern = (value: unknown) =>
  typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        dateStyle: "short",
        timeStyle: "medium",
      }).format(new Date(value))
    : display(value);
export function QueueControls({
  queue,
  queues,
  select,
  canWrite,
  busy,
  preview,
  history,
}: {
  queue?: Queue;
  queues: Queue[];
  select: (id: string) => void;
  canWrite: boolean;
  busy: boolean;
  preview: (options: QueueActionOptions) => void;
  history: () => void;
}) {
  const [details, setDetails] = useState<Details>(),
    [error, setError] = useState(""),
    [options, setOptions] = useState<QueueActionOptions>({ queueAction: "logout_all" });
  const queueId = queue?.id;
  const load = useCallback(async () => {
    if (!queueId) return;
    try {
      const r = await fetch(`/api/queue-tools?queueId=${encodeURIComponent(queueId)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setDetails(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [queueId]);
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);
  const current = details?.queue.id === queue?.id ? details : undefined;
  return (
    <>
      <section className="panel import-panel">
        <h2>Queue controls and diagnostics</h2>
        <p>
          These controls operate on agent login status. A queue with no logged-in agents still
          follows GoTo’s configured no-agent/fallback routing.
        </p>
        <label>
          Queue to inspect
          <select value={queue?.id || ""} onChange={(e) => select(e.target.value)}>
            {queues.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name} · Ext {q.extensionNumber}
              </option>
            ))}
          </select>
        </label>
        <button className="btn secondary" onClick={() => void load()}>
          Refresh queue details
        </button>
        {error && (
          <p role="alert" className="message error">
            {error}
          </p>
        )}
      </section>
      <div className="connection-grid">
        <section className="panel import-panel">
          <span className="eyebrow">EXPLICIT AGENT ACTION</span>
          <h2>Choose the result you want</h2>
          <QueueActionFields value={options} change={setOptions} disabled={busy || !canWrite} />
          <button
            className="btn primary"
            disabled={
              !queue ||
              !canWrite ||
              busy ||
              (options.queueAction !== "logout_all" && !options.userKeys?.length)
            }
            onClick={() => preview(options)}
          >
            Preview agent changes
          </button>
          <p className="muted">
            The next screen lists the exact target agents and requires a typed login/logout
            confirmation. This button makes no membership changes.
          </p>
          {!canWrite && (
            <p className="muted">
              An application administrator, enabled live writes and an allowed queue are required to
              make changes.
            </p>
          )}
        </section>
        <section className="panel import-panel">
          <span className="eyebrow">CURRENT GOTO STATE</span>
          <h2>{queue?.name || "Choose a queue"}</h2>
          {current ? (
            <>
              <dl>
                {[
                  ["Queue UUID", current.queue.id],
                  ["Extension", current.queue.extensionNumber],
                  ["Queue type", current.queue.type],
                  ["Currently logged in", current.members.length],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {current.nameWarning && <p className="message warning">{current.nameWarning}</p>}
              <p>
                {current.members.map((m) => m.name || m.userKey).join(", ") ||
                  "No agents are currently logged in."}
              </p>
            </>
          ) : (
            <p>Load the queue’s current metadata and roster.</p>
          )}
          <button className="text-button" onClick={history}>
            Open call history and pickup review
          </button>
        </section>
      </div>
      {current && (
        <>
          <section className="panel import-panel">
            <span className="eyebrow">EXTENSION METADATA · READ ONLY</span>
            <h2>Queue extension details</h2>
            <p>
              Queue settings are not writable through GoTo’s direct-line extension editor. The
              fields below show only what GoTo returns.
            </p>
            {current.extensionError && <p className="message warning">{current.extensionError}</p>}
            {current.extension && (
              <>
                <dl>
                  {[
                    ["Name", "name"],
                    ["Extension number", "number"],
                    ["Extension resource ID", "id"],
                    ["Language", "language"],
                    ["Region", "extensionRegion"],
                    ["Omitted from directories", "omitFromDirectories"],
                    ["Omitted from auto attendants", "omitFromAutoAttendants"],
                    ["Shared appearance (line-oriented field)", "sharedAppearance"],
                    ["Organization UUID", "organizationId"],
                  ]
                    .filter(([, key]) => current.extension![key] !== undefined)
                    .map(([label, key]) => (
                      <div key={key}>
                        <dt>{label}</dt>
                        <dd>{display(current.extension![key])}</dd>
                      </div>
                    ))}
                </dl>
                <details>
                  <summary>All returned extension fields</summary>
                  <pre className="diagnostic-json">
                    {JSON.stringify(current.extension, null, 2)}
                  </pre>
                </details>
              </>
            )}
          </section>
          <QueueAnalytics queueId={current.queue.id} />
          <section className="panel import-panel">
            <span className="eyebrow">GOTO API CAPABILITIES</span>
            <h2>What can be controlled here?</h2>
            <div className="capability-grid">
              {current.capabilities.map((c) => (
                <article key={c.title}>
                  <span className="badge">{c.status}</span>
                  <h3>{c.title}</h3>
                  <p>{c.detail}</p>
                </article>
              ))}
            </div>
            <a
              href="https://developer.goto.com/GoToConnect/#tag/Call-Queues"
              target="_blank"
              rel="noreferrer"
            >
              GoTo queue API reference
            </a>
            <p className="muted">
              Additional analytics scope: cc-analytics.v1.agent-status.read. Enabling a scope on the
              OAuth client requires the integration owner to reconnect GoTo.
            </p>
          </section>
        </>
      )}
    </>
  );
}
function QueueAnalytics({ queueId }: { queueId: string }) {
  const [view, setView] = useState("metrics"),
    [range, setRange] = useState("24"),
    [start, setStart] = useState(""),
    [end, setEnd] = useState(""),
    [agents, setAgents] = useState("");
  const [result, setResult] = useState<Analytics>(),
    [source, setSource] = useState(""),
    [request, setRequest] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function load(more = false) {
    setBusy(true);
    setError("");
    try {
      const query = more
        ? new URLSearchParams(request)
        : new URLSearchParams({
            view,
            queueId,
            start:
              range === "custom"
                ? new Date(start).toISOString()
                : new Date(Date.now() - Number(range) * 3600000).toISOString(),
            end: range === "custom" ? new Date(end).toISOString() : new Date().toISOString(),
            ...(agents && view === "agents" ? { agentIds: agents } : {}),
          });
      if (more && result?.nextPageMarker) query.set("marker", result.nextPageMarker);
      const r = await fetch(`/api/queue-tools?${query}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Analytics request failed.");
      setResult(
        more && result
          ? {
              ...d,
              items: [...(result.items || []), ...(d.items || [])],
              rows: [...(result.rows || []), ...(d.rows || [])],
            }
          : d,
      );
      setRequest(query.toString());
      setSource(query.get("view") || view);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const rows =
    source === "metrics"
      ? (result?.items || []).flatMap((p) =>
          Array.isArray(p.queueMetricsItems)
            ? p.queueMetricsItems.map((m: Record<string, unknown>) => ({
                period: p.startTime,
                ...m,
              }))
            : [],
        )
      : source === "agents"
        ? result?.items || []
        : result?.rows || [];
  const columns: Record<
    string,
    { label: string; value: (r: Record<string, unknown>) => string }[]
  > = {
    metrics: [
      { label: "Period · Eastern", value: (r) => eastern(r.period) },
      ...[
        ["Calls", "totalCalls"],
        ["Handled", "handledCalls"],
        ["Abandoned", "abandonedCalls"],
        ["Talk seconds", "totalTalkTimeSec"],
        ["Hold seconds", "totalHoldTimeSec"],
        ["Wrap-up seconds", "totalWrapUpTimeSec"],
        ["Wait seconds", "totalWaitTimeSec"],
        ["Service level %", "serviceLevelPercent"],
      ].map(([label, key]) => ({ label, value: (r: Record<string, unknown>) => display(r[key]) })),
    ],
    agents: [
      { label: "Agent", value: (r) => display(r.agentName || r.agentId) },
      { label: "State", value: (r) => display(r.superstate) },
      { label: "Substate", value: (r) => display(r.substate) },
      { label: "Start · Eastern", value: (r) => eastern(r.startTime) },
      { label: "End · Eastern", value: (r) => eastern(r.endTime) },
      { label: "Duration seconds", value: (r) => display(r.duration) },
    ],
    visits: [
      { label: "Started · Eastern", value: (r) => eastern(r.started) },
      { label: "Outcome", value: (r) => display(r.outcome) },
      { label: "Agent", value: (r) => display(r.people) },
      { label: "Queue wait seconds", value: (r) => display(r.waitSeconds) },
      { label: "Agent ring seconds", value: (r) => display(r.ringSeconds) },
    ],
  };
  return (
    <section className="panel import-panel">
      <span className="eyebrow">QUEUE HISTORY AND ANALYTICS</span>
      <h2>Metrics, callers and agent states</h2>
      <div className="history-filters">
        <label>
          View
          <select value={view} onChange={(e) => setView(e.target.value)}>
            <option value="metrics">15-minute queue metrics</option>
            <option value="agents">Historical agent states</option>
            <option value="visits">Queue caller visits</option>
          </select>
        </label>
        <label>
          Range
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="1">Last hour</option>
            <option value="24">Last 24 hours</option>
            <option value="168">Last 7 days</option>
            <option value="custom">Custom, up to 31 days</option>
          </select>
        </label>
        {range === "custom" && (
          <>
            <label>
              Start · browser local
              <input
                type="datetime-local"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              End · browser local
              <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
            </label>
          </>
        )}
        {view === "agents" && (
          <label>
            Agent IDs (optional)
            <input
              value={agents}
              onChange={(e) => setAgents(e.target.value)}
              placeholder="Comma-separated agent IDs"
            />
          </label>
        )}
        <button className="btn primary" disabled={busy} onClick={() => void load()}>
          {busy ? "Loading…" : "Load analytics"}
        </button>
      </div>
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <p>{result.notice}</p>
          <small>Fetched {eastern(result.retrievedAt)} Eastern</small>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {columns[source]?.map((c) => (
                    <th key={c.label}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {columns[source]?.map((c) => (
                      <td key={c.label}>{c.value(r)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && (
            <p>No records returned on the loaded pages. Recent activity may still be processing.</p>
          )}
          {result.nextPageMarker && (
            <button className="btn secondary" disabled={busy} onClick={() => void load(true)}>
              Load more
            </button>
          )}
          <details>
            <summary>All returned analytics fields</summary>
            <pre className="diagnostic-json">{JSON.stringify(result, null, 2)}</pre>
          </details>
        </>
      )}
    </section>
  );
}
