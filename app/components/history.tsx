"use client";
import { useEffect, useState } from "react";
import type { HistoryRow } from "@/lib/history";
import type { Queue } from "@/lib/types";
type Page = { rows: HistoryRow[]; nextPageMarker?: string; notice: string; retrievedAt: string };
const eastern = (s: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(s));
export function HistoryPanel({
  queues,
  review,
  administrator,
}: {
  queues: Queue[];
  review: () => void;
  administrator: boolean;
}) {
  const [source, setSource] = useState("calls"),
    [range, setRange] = useState("24"),
    [queue, setQueue] = useState(""),
    [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  const [page, setPage] = useState<Page>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [request, setRequest] = useState<URLSearchParams>();
  async function load(more = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const query =
        more && request
          ? new URLSearchParams(request)
          : new URLSearchParams({
              source,
              ...(range === "custom"
                ? { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
                : {
                    start: new Date(Date.now() - Number(range) * 3600000).toISOString(),
                    end: new Date().toISOString(),
                  }),
              ...(queue && source === "queues" ? { queueId: queue } : {}),
            });
      if (more && page?.nextPageMarker) query.set("marker", page.nextPageMarker);
      const r = await fetch(`/api/history?${query}`, { cache: "no-store" });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      if (more && data.nextPageMarker === page?.nextPageMarker)
        throw Error("Provider repeated a page marker. Refresh the history.");
      setPage({ ...data, rows: more ? [...(page?.rows || []), ...data.rows] : data.rows });
      setRequest(query);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function analyze(ids: string[]) {
    setBusy(true);
    setError("");
    setNotice("");
    let observations = 0,
      completed = 0;
    try {
      for (const id of [...new Set(ids)].slice(0, 10)) {
        const r = await fetch("/api/history", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        });
        const d = await r.json();
        if (!r.ok) throw Error(d.error);
        observations += d.count;
        completed++;
      }
      setNotice(
        `${completed} reports analyzed; ${observations} participant observations saved. Open Pickup review to inspect them.`,
      );
    } catch (e) {
      setError(`${completed} reports processed before stopping: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, []);
  const inbound =
    page?.rows.filter((r) => r.direction === "INBOUND").flatMap((r) => r.conversationIds) || [];
  return (
    <>
      <div className="info-banner">
        <div>
          <strong>Real history from GoTo, with source and freshness shown</strong>
          <p>
            Call history lists completed conversations. Queue history lists queue visits and agent
            outcomes. Neither is the application’s reset audit log. Reconnect GoTo if additional
            scopes are requested.
          </p>
        </div>
      </div>
      <section className="panel import-panel">
        <div className="history-filters">
          <label>
            History source
            <select
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPage(undefined);
                setRequest(undefined);
              }}
            >
              <option value="calls">Call history</option>
              <option value="queues">Queue history</option>
            </select>
          </label>
          <label>
            Time range
            <select value={range} onChange={(e) => setRange(e.target.value)}>
              <option value="24">Last 24 hours</option>
              <option value="168">Last 7 days</option>
              <option value="custom">Custom (up to 31 days)</option>
            </select>
          </label>
          {source === "queues" && (
            <label>
              Queue
              <select value={queue} onChange={(e) => setQueue(e.target.value)}>
                <option value="">All queues</option>
                {queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name} · {q.extensionNumber}
                  </option>
                ))}
              </select>
            </label>
          )}
          {range === "custom" && (
            <>
              <label>
                Start · browser local time
                <input
                  type="datetime-local"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label>
                End · browser local time
                <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
              </label>
            </>
          )}
          <button className="btn primary" disabled={busy} onClick={() => void load()}>
            {busy ? "Working…" : "Load / refresh history"}
          </button>
        </div>
      </section>
      {error && (
        <div role="alert" className="message error" style={{ marginTop: 18 }}>
          {error} Previous results, if shown, belong to the last successful request.
        </div>
      )}
      {notice && (
        <div role="status" className="message success" style={{ marginTop: 18 }}>
          {notice}
          <button className="text-button" onClick={review}>
            Open pickup review
          </button>
        </div>
      )}
      {page && (
        <section className="panel recent">
          <div className="panel-title">
            <div>
              <h2>
                {request?.get("source") === "queues" ? "Queue visits" : "Completed conversations"}
              </h2>
              <p className="muted" style={{ fontSize: 13 }}>
                Fetched {eastern(page.retrievedAt)} Eastern · {page.rows.length} rows loaded
              </p>
            </div>
            <button
              className="btn secondary"
              disabled={busy || !administrator || !inbound.length}
              onClick={() => void analyze(inbound)}
            >
              Analyze up to 10 inbound reports
            </button>
          </div>
          <p className="padded muted">{page.notice}</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Started · Eastern</th>
                  <th>Caller / participants</th>
                  <th>Outcome</th>
                  <th>Queue timing</th>
                  <th>Pickup review</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((r, i) => (
                  <tr key={`${r.id}:${i}`}>
                    <td>
                      {eastern(r.started)}
                      <small className="block">{r.direction}</small>
                    </td>
                    <td>
                      <strong>{r.caller || "Not supplied"}</strong>
                      <small className="block">
                        {r.people.join(", ") || "No participant labels supplied"}
                      </small>
                      {r.queue && <span className="queue-chip">{r.queue}</span>}
                    </td>
                    <td>{r.outcome || "Not supplied"}</td>
                    <td>
                      {r.waitSeconds !== undefined
                        ? `${r.waitSeconds}s queue wait`
                        : "Not a queue metric"}
                      {r.ringSeconds !== undefined && (
                        <small className="block">{r.ringSeconds}s agent ring (whole seconds)</small>
                      )}
                    </td>
                    <td>
                      <button
                        className="text-button"
                        disabled={
                          busy ||
                          !administrator ||
                          r.direction !== "INBOUND" ||
                          !r.conversationIds.length
                        }
                        onClick={() => void analyze(r.conversationIds)}
                      >
                        Analyze report
                      </button>
                      <small className="block">{r.conversationIds.join(", ")}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!page.rows.length && (
            <div className="empty">
              <h3>No records returned for this window</h3>
              <p>Try a wider range. Very recent calls may still be processing.</p>
            </div>
          )}
          <div className="panel-footer">
            <span>
              {page.nextPageMarker
                ? "More results available; this is a partial list."
                : "End of returned results."}
            </span>
            <button
              className="btn secondary"
              disabled={busy || !page.nextPageMarker}
              onClick={() => void load(true)}
            >
              Load more
            </button>
          </div>
        </section>
      )}
    </>
  );
}
