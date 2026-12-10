"use client";
import { useState } from "react";
import { queueAction, queueActionLabels } from "@/lib/queue-actions";
import type { Queue, Schedule } from "@/lib/types";
import { QueueActionFields } from "./queue-action-fields";
import { scheduleBlockers, type SchedulerStatus } from "@/lib/schedule-readiness";
const CHIP_LIMIT = 12;
const RESULT_LIMIT = 6;
export function ScheduleCard({
  schedule,
  queues,
  busy,
  save,
  remove,
  scheduler,
}: {
  schedule: Schedule;
  queues: Queue[];
  busy: boolean;
  save: (s: Schedule) => void;
  remove: () => void;
  scheduler: SchedulerStatus;
}) {
  const [draft, setDraft] = useState(schedule),
    [search, setSearch] = useState("");
  const [showAllChips, setShowAllChips] = useState(false),
    [showAllResults, setShowAllResults] = useState(false);
  const available = queues.filter(
    (q) =>
      !draft.queueIds.includes(q.id) &&
      `${q.name} ${q.extensionNumber}`.toLowerCase().includes(search.toLowerCase()),
  );
  const setQueues = (queueIds: string[]) => setDraft({ ...draft, queueIds });
  const selected = queues.filter((q) => draft.queueIds.includes(q.id));
  const blockers = scheduleBlockers(draft, scheduler);
  return (
    <form
      className="panel schedule-card"
      onSubmit={(e) => {
        e.preventDefault();
        save(draft);
      }}
    >
      <div className="schedule-top">
        <strong>Agent action schedule</strong>
        <button
          type="button"
          role="switch"
          aria-checked={draft.enabled}
          disabled={busy}
          className={`toggle ${draft.enabled ? "on" : "off"}`}
          onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
        >
          <span className="toggle-track">
            <span className="toggle-knob" />
          </span>
          <span className="toggle-text">{draft.enabled ? "ON" : "OFF"}</span>
        </button>
      </div>
      <p className="muted">
        This switch enables this automation only. It does not turn incoming queue calls on or off.
        Save to apply changes.
      </p>
      <div className={`message ${draft.enabled && !blockers.length ? "success" : "warning"}`}>
        <div>
          <strong>
            {draft.enabled ? "Schedule ON after saving" : "Schedule OFF — will not run"}
          </strong>
          {blockers.length > 0 && (
            <>
              <p>Required before this schedule can run:</p>
              <ul>
                {blockers.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </>
          )}
          {!draft.enabled && <p>Saving this form keeps it OFF unless you switch it ON.</p>}
        </div>
      </div>
      <div className="schedule-columns">
        <div className="schedule-col">
          <label>
            Schedule name
            <input
              disabled={busy}
              value={draft.label}
              maxLength={80}
              required
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            />
          </label>
          <QueueActionFields
            value={draft}
            disabled={busy}
            change={(options) => setDraft({ ...draft, ...options })}
          />
          <label>
            Repeat
            <select
              disabled={busy}
              value={draft.date ? "once" : "weekly"}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  date:
                    e.target.value === "once"
                      ? new Intl.DateTimeFormat("en-CA", {
                          timeZone: "America/New_York",
                          year: "numeric",
                          month: "2-digit",
                          day: "2-digit",
                        }).format(new Date())
                      : undefined,
                })
              }
            >
              <option value="weekly">Every selected weekday</option>
              <option value="once">Once on a specific date</option>
            </select>
          </label>
          {draft.date && (
            <label>
              Date · Eastern
              <input
                disabled={busy}
                required
                type="date"
                value={draft.date}
                onChange={(e) => {
                  const date = e.target.value;
                  setDraft({
                    ...draft,
                    date,
                    days: date ? [new Date(date + "T12:00:00Z").getUTCDay()] : draft.days,
                  });
                }}
              />
            </label>
          )}
          <label>
            Action time · Eastern
            <input
              disabled={busy}
              className="time-input"
              type="time"
              required
              value={draft.time}
              onChange={(e) => setDraft({ ...draft, time: e.target.value })}
            />
          </label>
          {!draft.date && (
            <fieldset>
              <legend>Run on</legend>
              <div className="day-picker">
                {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                  <button
                    key={i}
                    disabled={busy}
                    type="button"
                    aria-label={
                      [
                        "Sunday",
                        "Monday",
                        "Tuesday",
                        "Wednesday",
                        "Thursday",
                        "Friday",
                        "Saturday",
                      ][i]
                    }
                    aria-pressed={draft.days.includes(i)}
                    className={draft.days.includes(i) ? "selected" : ""}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        days: draft.days.includes(i)
                          ? draft.days.filter((v) => v !== i)
                          : [...draft.days, i],
                      })
                    }
                  >
                    {d}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
        <div className="schedule-col">
          <fieldset>
            <legend>Target queues · {selected.length} selected</legend>
            {selected.length > 0 && (
              <div className="queue-chips">
                {(showAllChips ? selected : selected.slice(0, CHIP_LIMIT)).map((q) => (
                  <span className="queue-chip" key={q.id}>
                    {q.name} · {q.extensionNumber}
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Remove ${q.name}`}
                      onClick={() => setQueues(draft.queueIds.filter((id) => id !== q.id))}
                    >
                      ×
                    </button>
                  </span>
                ))}
                {selected.length > CHIP_LIMIT && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setShowAllChips(!showAllChips)}
                  >
                    {showAllChips ? "Show fewer" : `Show all ${selected.length}`}
                  </button>
                )}
              </div>
            )}
            <input
              aria-label="Search target queues"
              type="search"
              placeholder="Search to add queues by name or extension"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setShowAllResults(false);
              }}
            />
            <div className="queue-results">
              {(showAllResults ? available : available.slice(0, RESULT_LIMIT)).map((q) => (
                <button
                  type="button"
                  className="queue-result"
                  key={q.id}
                  disabled={busy}
                  onClick={() => setQueues([...draft.queueIds, q.id])}
                >
                  <span>
                    {q.name} · Ext {q.extensionNumber}
                  </span>
                  <strong>+ Add</strong>
                </button>
              ))}
              {!available.length && (
                <p className="muted">
                  {search ? "No matching queues left to add." : "All queues are selected."}
                </p>
              )}
            </div>
            <div className="selection-actions">
              {available.length > RESULT_LIMIT && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setShowAllResults(!showAllResults)}
                >
                  {showAllResults ? "Show fewer" : `Show all ${available.length} results`}
                </button>
              )}
              <button
                className="text-button"
                type="button"
                disabled={busy || !available.length}
                onClick={() => setQueues([...draft.queueIds, ...available.map((q) => q.id)])}
              >
                Add {available.length} {search ? "matching" : "remaining"}
              </button>
              <button
                className="text-button"
                type="button"
                disabled={busy || !selected.length}
                onClick={() => setQueues([])}
              >
                Clear queues
              </button>
            </div>
          </fieldset>
        </div>
      </div>
      <div className="action-summary">
        <strong>
          {draft.enabled ? "When this schedule runs" : "If you enable and save this schedule"}:
        </strong>
        <p>
          {queueActionLabels[queueAction(draft)]} at {draft.time} Eastern
          {draft.date ? ` on ${draft.date}` : " on the selected weekdays"}.
        </p>
        <p>
          {selected.map((q) => `${q.name} (ext ${q.extensionNumber})`).join(", ") ||
            "No queues selected."}
        </p>
        <small>
          One-time action at each due time. No toggle, queue closure or ring-strategy change. Missed
          executions are not replayed hours later.
        </small>
      </div>
      <div className="schedule-bottom">
        <button className="btn primary" disabled={busy || (draft.enabled && blockers.length > 0)}>
          {draft.enabled ? "Save enabled schedule" : "Save schedule as OFF"}
        </button>
        <button type="button" className="text-button muted" disabled={busy} onClick={remove}>
          Remove schedule
        </button>
      </div>
    </form>
  );
}
