"use client";
import { useEffect, useRef, useState } from "react";
import { TIMING_BATCH, type CallRef } from "@/lib/answer-timing";
import { MIN_CONTESTED, evenSample, summarizeRings, type CallRings } from "@/lib/ring-race";

const flagLabel = { review: "Review", watch: "Watch", none: "—" } as const;
const flagTone = { review: "red", watch: "amber", none: "neutral" } as const;

export function RingRace({ sample }: { sample: CallRef[] }) {
  const available = sample.length;
  const sizes = [...new Set([50, 100, available].filter((n) => n <= available && n > 0))];
  const [size, setSize] = useState(Math.min(100, available)),
    [rings, setRings] = useState<CallRings[]>([]),
    [running, setRunning] = useState(false),
    [started, setStarted] = useState(false),
    [error, setError] = useState(""),
    abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function run() {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setRings([]);
    setError("");
    setStarted(true);
    setRunning(true);
    const calls = evenSample(sample, size);
    try {
      for (let i = 0; i < calls.length; i += TIMING_BATCH) {
        const r = await fetch("/api/answer-speed/rings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({ calls: calls.slice(i, i + TIMING_BATCH) }),
        });
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        setRings((prev) => [...prev, ...data.rings]);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      if (abort.current === controller) setRunning(false);
    }
  }

  const summary = summarizeRings(rings);
  function download() {
    const header = [
      "Agent",
      "Calls rang",
      "Answered",
      "Answer rate %",
      "Raced",
      "Won",
      "Expected wins",
      "Win share %",
      "Times expected",
      "Median winning delay (ms)",
      "Flag",
    ];
    const rows = summary.agents.map((a) => [
      a.name,
      a.offered,
      a.answered,
      a.answerRate,
      a.contested,
      a.contestedWon,
      a.expectedWins,
      a.winShare,
      a.winRatio,
      a.medianWinMs ?? "",
      flagLabel[a.flag],
    ]);
    const text = [header, ...rows]
      .map((r) => r.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `ring-race-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const firstError = rings.find((r) => r.error)?.error;
  return (
    <div className="timing-detail">
      <h3>Who wins when several phones ring at once?</h3>
      <p className="muted">
        Opens a spread of calls from this range and looks at everyone whose phone rang. If an agent
        keeps beating the other phones that rang at the same moment, they are getting far more than
        their share of calls. Fast fingers can do some of this, so it is a reason to look closer.
      </p>
      <div className="answer-speed-controls">
        <label>
          Calls to open
          <select value={size} onChange={(e) => setSize(Number(e.target.value))} disabled={running}>
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n === available ? `All ${n}` : `${n} spread across the range`}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" disabled={running || !available} onClick={() => void run()}>
          {running ? "Checking…" : started ? "Check again" : "Check who wins"}
        </button>
        {running && (
          <button className="btn secondary" onClick={() => abort.current?.abort()}>
            Stop
          </button>
        )}
        {summary.agents.length > 0 && (
          <button className="btn secondary" onClick={download}>
            Download CSV
          </button>
        )}
        {started && (
          <span className="muted">
            {rings.length} of {Math.min(size, available)} calls opened
          </span>
        )}
      </div>
      {!available && <p className="muted">GoTo did not return call references for this range.</p>}
      {error && (
        <div className="message warning" role="alert">
          {error}
        </div>
      )}
      {rings.length > 0 && (
        <>
          <p className="muted">
            {summary.conversations} calls read, {summary.contested} of them rang several agents at
            the same moment.
            {summary.unreadable > 0 &&
              ` ${summary.unreadable} could not be read${firstError ? ` (${firstError})` : ""}.`}
          </p>
          {summary.conversations > 0 && summary.contested === 0 && (
            <p className="muted">
              No call rang more than one agent at once, so this queue may ring one agent at a time.
              There is no race to compare here. Look at answer rate instead.
            </p>
          )}
          {summary.agents.length > 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>Calls rang</th>
                    <th>Answered</th>
                    <th>Raced</th>
                    <th>Won</th>
                    <th>Expected</th>
                    <th>Win share</th>
                    <th>Median win time</th>
                    <th>Flag</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.agents.map((a) => (
                    <tr key={a.key}>
                      <td>
                        <strong>{a.name}</strong>
                        {a.reasons.map((r) => (
                          <small className="block" key={r}>
                            {r}
                          </small>
                        ))}
                      </td>
                      <td>{a.offered}</td>
                      <td>
                        {a.answered}
                        <small className="block">{a.answerRate}% of rings</small>
                      </td>
                      <td>{a.contested}</td>
                      <td>{a.contestedWon}</td>
                      <td>{a.expectedWins}</td>
                      <td>
                        {a.contested ? `${a.winShare}%` : "—"}
                        {a.contested > 0 && <small className="block">{a.winRatio}× expected</small>}
                      </td>
                      <td>
                        {a.medianWinMs === undefined ? "—" : `${a.medianWinMs.toLocaleString()} ms`}
                      </td>
                      <td>
                        <span className={`badge ${flagTone[a.flag]}`}>{flagLabel[a.flag]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted">
            “Raced” counts calls where the agent’s phone started ringing within 3 seconds of the
            winner’s. “Expected” is the number of wins they would get if every phone that rang had
            an equal chance. Flags need at least {MIN_CONTESTED} races. Agents with fewer races are
            listed without a flag.
          </p>
        </>
      )}
    </div>
  );
}
