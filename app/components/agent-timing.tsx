"use client";
import { useEffect, useRef, useState } from "react";
import type { AgentSpeed } from "@/lib/answer-speed";
import {
  FAST_MS,
  MIN_TIMED,
  QUICK_MS,
  TIMING_BATCH,
  summarizeTimings,
  type CallTiming,
} from "@/lib/answer-timing";

const flagLabel = { review: "Review", watch: "Watch", none: "No flag" } as const;
const flagTone = { review: "red", watch: "amber", none: "neutral" } as const;
const ms = (n: number) => `${n.toLocaleString()} ms`;
const clock = (iso: string) =>
  `${new Date(iso).toLocaleTimeString([], { hour12: false })}.${String(Date.parse(iso) % 1000).padStart(3, "0")}`;

function csv(agent: AgentSpeed, timings: CallTiming[]) {
  const header = [
    "Agent",
    "Conversation",
    "Call started",
    "Ringing",
    "Connected",
    "Ring to answer (ms)",
    "GoTo reported (s)",
    "Device",
    "Notes",
  ];
  const rows = timings.map((t) => [
    agent.name,
    t.conversationSpaceId,
    t.startedAt ?? "",
    t.ringingAt ?? "",
    t.connectedAt ?? "",
    t.delayMs ?? "",
    t.ringSeconds ?? "",
    t.deviceId ?? "",
    t.error ?? t.notes.join("; "),
  ]);
  return [header, ...rows]
    .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
    .join("\n");
}

export function AgentTiming({ agent }: { agent: AgentSpeed }) {
  const available = agent.recent.length;
  const cap = Math.min(50, available);
  const sizes = [...new Set([10, 25, cap].filter((n) => n <= cap))];
  const [size, setSize] = useState(Math.min(25, available)),
    [timings, setTimings] = useState<CallTiming[]>([]),
    [running, setRunning] = useState(false),
    [error, setError] = useState(""),
    [started, setStarted] = useState(false),
    abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function run() {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setTimings([]);
    setError("");
    setStarted(true);
    setRunning(true);
    const calls = agent.recent.slice(0, size);
    try {
      for (let i = 0; i < calls.length; i += TIMING_BATCH) {
        const r = await fetch("/api/answer-speed/timing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            agent: { id: agent.agentId, userKey: agent.userKey, name: agent.name },
            calls: calls.slice(i, i + TIMING_BATCH),
          }),
        });
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        setTimings((prev) => [...prev, ...data.timings]);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      if (abort.current === controller) setRunning(false);
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([csv(agent, timings)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `answer-timing-${agent.name.replace(/\W+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const summary = summarizeTimings(
    timings.flatMap((t) => (t.delayMs === undefined ? [] : [t.delayMs])),
  );
  const untimed = timings.length - summary.count;
  return (
    <div className="timing-detail">
      <div className="answer-speed-controls">
        <label>
          Recent answered calls to check
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} disabled={running}>
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n === available ? `All ${n}` : `Newest ${n}`}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" disabled={running} onClick={() => void run()}>
          {running ? "Checking…" : started ? "Check again" : "Check exact timing"}
        </button>
        {running && (
          <button className="btn secondary" onClick={() => abort.current?.abort()}>
            Stop
          </button>
        )}
        {timings.length > 0 && (
          <button className="btn secondary" onClick={download}>
            Download CSV
          </button>
        )}
        {started && (
          <span className="muted">
            {timings.length} of {Math.min(size, available)} calls checked
          </span>
        )}
      </div>
      {!started && (
        <p className="muted">
          Opens each call’s detailed event report and measures, to the millisecond, how long{" "}
          {agent.name}’s phone rang before it connected. One request per call, so 25 calls takes a
          few seconds.
        </p>
      )}
      {error && (
        <div className="message warning" role="alert">
          {error}
        </div>
      )}
      {summary.count > 0 && (
        <>
          <div className="timing-stats">
            <div>
              <small>Median</small>
              <strong>{ms(summary.medianMs)}</strong>
            </div>
            <div>
              <small>Fastest</small>
              <strong>{ms(summary.fastestMs)}</strong>
            </div>
            <div>
              <small>Slowest</small>
              <strong>{ms(summary.slowestMs)}</strong>
            </div>
            <div>
              <small>Spread</small>
              <strong>±{ms(summary.spreadMs)}</strong>
            </div>
            <div>
              <small>Under {FAST_MS} ms</small>
              <strong>{summary.pctUnder500}%</strong>
            </div>
            <div>
              <small>Under {QUICK_MS / 1000} s</small>
              <strong>{summary.pctUnder1000}%</strong>
            </div>
            <div>
              <small>Timed calls</small>
              <strong>{summary.count}</strong>
            </div>
            <div>
              <small>Result</small>
              <span className={`badge ${flagTone[summary.flag]}`}>{flagLabel[summary.flag]}</span>
            </div>
          </div>
          {summary.reasons.map((r) => (
            <p className="muted" key={r}>
              {r}.
            </p>
          ))}
          {summary.count < MIN_TIMED && (
            <p className="muted">
              Only {summary.count} timed {summary.count === 1 ? "call" : "calls"} so far. A result
              needs at least {MIN_TIMED}.
            </p>
          )}
        </>
      )}
      {untimed > 0 && (
        <p className="muted">
          {untimed} {untimed === 1 ? "call" : "calls"} could not be timed (GoTo had no usable
          ringing or connected event). They are listed below and left out of the statistics.
        </p>
      )}
      {timings.length > 0 && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Call started</th>
                <th>Ring to answer</th>
                <th>GoTo queue report</th>
                <th>Device</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {timings.map((t, i) => (
                <tr key={`${t.conversationSpaceId}-${i}`}>
                  <td>
                    {t.startedAt ? new Date(t.startedAt).toLocaleString() : "Unknown"}
                    <small className="block">{t.conversationSpaceId}</small>
                  </td>
                  <td className="number">
                    {t.delayMs === undefined ? "Unavailable" : <strong>{ms(t.delayMs)}</strong>}
                    {t.ringingAt && t.connectedAt && (
                      <small className="block">
                        {clock(t.ringingAt)} → {clock(t.connectedAt)}
                      </small>
                    )}
                  </td>
                  <td>{t.ringSeconds === undefined ? "—" : `${t.ringSeconds}s`}</td>
                  <td>
                    <small className="block">{t.deviceId || "Not supplied"}</small>
                  </td>
                  <td>
                    <small className="block">
                      {t.error || t.notes.join(" · ") || "Complete event sequence"}
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">
        Timing comes from GoTo’s own event timestamps. It is a review signal, not proof of auto
        answer: network delay, transfers and missing events all affect it, and a very fast human
        answer is possible. Compare against the agent’s peers and look for a consistent pattern.
      </p>
    </div>
  );
}
