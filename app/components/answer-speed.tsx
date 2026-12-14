"use client";
import { Fragment, useState } from "react";
import type { AgentSpeed, AnswerSpeedReport } from "@/lib/answer-speed";
import type { Queue } from "@/lib/types";
import { AgentTiming } from "./agent-timing";
import { RingRace } from "./ring-race";

const flagLabel = { review: "Review", watch: "Watch", none: "—" } as const;
const flagTone = { review: "red", watch: "amber", none: "neutral" } as const;

function csv(report: AnswerSpeedReport) {
  const header = [
    "Agent",
    "Answered calls",
    "Median ring (s)",
    "Average ring (s)",
    "Fastest (s)",
    "Spread (s)",
    "% reported 0s",
    "% within 2s",
    "Flag",
    "Why",
  ];
  const rows = report.agents.map((a: AgentSpeed) => [
    a.name,
    a.calls,
    a.medianSeconds,
    a.meanSeconds,
    a.fastestSeconds,
    a.spreadSeconds,
    a.pctUnder1s,
    a.pctUnder2s,
    flagLabel[a.flag],
    a.reasons.join("; "),
  ]);
  return [header, ...rows]
    .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
    .join("\n");
}

export function AnswerSpeedPanel({ queues }: { queues: Queue[] }) {
  const [days, setDays] = useState("7"),
    [queue, setQueue] = useState(""),
    [minCalls, setMinCalls] = useState(10),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [report, setReport] = useState<AnswerSpeedReport>(),
    [open, setOpen] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    setOpen("");
    try {
      const query = new URLSearchParams({
        start: new Date(Date.now() - Number(days) * 86400000).toISOString(),
        end: new Date().toISOString(),
        minCalls: String(minCalls),
        ...(queue ? { queueId: queue } : {}),
      });
      const r = await fetch(`/api/answer-speed?${query}`, { cache: "no-store" });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      setReport(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function download() {
    if (!report) return;
    const url = URL.createObjectURL(new Blob([csv(report)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `answer-speed-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="panel" style={{ marginBottom: 22 }}>
      <div className="panel-title">
        <div>
          <span className="eyebrow">ANSWER SPEED BY AGENT</span>
          <h2>Who answers faster than people normally can</h2>
        </div>
      </div>
      <div className="padded">
        <p className="muted">
          Looks at how long each agent’s phone rang before they answered queue calls. GoTo reports
          this in whole seconds, so “0s” means under one second. A pattern of near-instant or
          identical answer times is a reason to look closer, not proof of auto answer.
        </p>
        <div className="answer-speed-controls">
          <label>
            Time range
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="1">Last 24 hours</option>
              <option value="7">Last 7 days</option>
              <option value="14">Last 14 days</option>
              <option value="31">Last 31 days</option>
            </select>
          </label>
          <label>
            Queue
            <select value={queue} onChange={(e) => setQueue(e.target.value)}>
              <option value="">All queues</option>
              {queues.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Minimum answered calls
            <input
              type="number"
              min="1"
              max="200"
              value={minCalls}
              onChange={(e) => setMinCalls(Math.max(1, Number(e.target.value)))}
            />
          </label>
          <button className="btn primary" disabled={busy} onClick={() => void run()}>
            {busy ? "Loading…" : "Run report"}
          </button>
          {report && report.agents.length > 0 && (
            <button className="btn secondary" onClick={download}>
              Download CSV
            </button>
          )}
        </div>
        {error && (
          <div className="message warning" role="alert">
            {error}
          </div>
        )}
        {report && (
          <>
            <p className="muted">
              {report.usedVisits} answered queue calls from {report.totalVisits} queue visits.
              Typical agent median: {report.peerMedianSeconds}s. Flags apply only to agents with{" "}
              {minCalls}+ answered calls.
              {report.truncated && " Results were cut off at the page limit; use a shorter range."}
            </p>
            {report.agents.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>Answered calls</th>
                      <th>Median ring</th>
                      <th>Average</th>
                      <th>Fastest</th>
                      <th>Spread</th>
                      <th>Reported 0s</th>
                      <th>Within 2s</th>
                      <th>Flag</th>
                      <th>Exact timing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.agents.map((a) => (
                      <Fragment key={a.key}>
                        <tr>
                          <td>
                            <strong>{a.name}</strong>
                            {a.reasons.map((r) => (
                              <small className="block" key={r}>
                                {r}
                              </small>
                            ))}
                          </td>
                          <td>{a.calls}</td>
                          <td>{a.medianSeconds}s</td>
                          <td>{a.meanSeconds}s</td>
                          <td>{a.fastestSeconds}s</td>
                          <td>±{a.spreadSeconds}s</td>
                          <td>{a.pctUnder1s}%</td>
                          <td>{a.pctUnder2s}%</td>
                          <td>
                            <span className={`badge ${flagTone[a.flag]}`}>{flagLabel[a.flag]}</span>
                          </td>
                          <td>
                            <button
                              className="btn secondary"
                              disabled={!a.recent.length}
                              title={
                                a.recent.length
                                  ? undefined
                                  : "GoTo did not return call references for this agent."
                              }
                              onClick={() => setOpen(open === a.key ? "" : a.key)}
                            >
                              {open === a.key ? "Hide" : "Check"}
                            </button>
                          </td>
                        </tr>
                        {open === a.key && (
                          <tr>
                            <td colSpan={10}>
                              <AgentTiming agent={a} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">
                No answered queue calls with an agent ring time were found for this range.
              </p>
            )}
            {report.sample.length > 0 && (
              <RingRace key={report.retrievedAt} sample={report.sample} />
            )}
            <details>
              <summary>How flags work and what GoTo reported</summary>
              <p className="muted">
                <strong>Review:</strong> at least half of the agent’s answers were reported as 0s.{" "}
                <strong>Watch:</strong> 60%+ of answers within 2s, or nearly the same answer time on
                every call. Call outcomes seen:{" "}
                {Object.entries(report.outcomes)
                  .map(([k, v]) => `${k} (${v})`)
                  .join(", ") || "none"}
                .
              </p>
            </details>
          </>
        )}
      </div>
    </section>
  );
}
