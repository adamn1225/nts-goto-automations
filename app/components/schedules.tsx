"use client";
import { useState } from "react";
import { queueAction, queueActionLabels } from "@/lib/queue-actions";
import type { Queue, Schedule } from "@/lib/types";
import { QueueActionFields } from "./queue-action-fields";
export function ScheduleCard({
  schedule,
  queues,
  busy,
  save,
  remove,
}: {
  schedule: Schedule;
  queues: Queue[];
  busy: boolean;
  save: (s: Schedule) => void;
  remove: () => void;
}) {
  const [draft, setDraft] = useState(schedule),
    [search, setSearch] = useState("");
  const visible = queues.filter((q) =>
    `${q.name} ${q.extensionNumber}`.toLowerCase().includes(search.toLowerCase()),
  );
  const selected = queues.filter((q) => draft.queueIds.includes(q.id));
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
        <label className="switch-label">
          <input
            disabled={busy}
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
          />
          {draft.enabled ? "Schedule on" : "Schedule off"}
        </label>
      </div>
      <p className="muted">
        This switch enables this automation only. It does not turn incoming queue calls on or off.
        Save to apply changes.
      </p>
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
                  ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][i]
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
      <fieldset>
        <legend>Target queues · {selected.length} selected</legend>
        <input
          aria-label="Search target queues"
          type="search"
          placeholder="Search names or extensions"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="queue-selection-list">
          {visible.map((q) => (
            <label className="checkbox-label" key={q.id}>
              <input
                disabled={busy}
                type="checkbox"
                checked={draft.queueIds.includes(q.id)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    queueIds: e.target.checked
                      ? [...draft.queueIds, q.id]
                      : draft.queueIds.filter((id) => id !== q.id),
                  })
                }
              />
              {q.name} · Ext {q.extensionNumber}
            </label>
          ))}
        </div>
        <div className="selection-actions">
          <button
            className="text-button"
            type="button"
            disabled={busy || !visible.length}
            onClick={() =>
              setDraft({
                ...draft,
                queueIds: [...new Set([...draft.queueIds, ...visible.map((q) => q.id)])],
              })
            }
          >
            Select {visible.length} matching
          </button>
          <button
            className="text-button"
            type="button"
            disabled={busy}
            onClick={() => setDraft({ ...draft, queueIds: [] })}
          >
            Clear queues
          </button>
        </div>
      </fieldset>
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
        <button className="btn primary" disabled={busy}>
          Save schedule
        </button>
        <button type="button" className="text-button muted" disabled={busy} onClick={remove}>
          Remove schedule
        </button>
      </div>
    </form>
  );
}
