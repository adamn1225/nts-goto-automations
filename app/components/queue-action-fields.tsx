"use client";
import { useEffect, useState } from "react";
import {
  queueAction,
  queueActionLabels,
  type QueueAction,
  type QueueActionOptions,
} from "@/lib/queue-actions";
export function QueueActionFields({
  value,
  change,
  disabled = false,
}: {
  value: QueueActionOptions;
  change: (value: QueueActionOptions) => void;
  disabled?: boolean;
}) {
  const action = queueAction(value),
    [exclude, setExclude] = useState(!!value.excludedUserKeys?.length),
    [users, setUsers] = useState<{ userKey: string; name: string }[]>([]),
    [query, setQuery] = useState(""),
    [error, setError] = useState("");
  const needsUsers = action !== "logout_all" || exclude,
    chosen = action === "logout_all" ? value.excludedUserKeys || [] : value.userKeys || [];
  useEffect(() => {
    if (!needsUsers || users.length) return;
    const controller = new AbortController();
    void fetch("/api/queue-tools?view=users", { signal: controller.signal })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Agent directory unavailable.");
        setUsers(d.users);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [needsUsers, users.length]);
  const matches = users.filter((u) =>
    `${u.name} ${u.userKey}`.toLowerCase().includes(query.toLowerCase()),
  );
  function select(keys: string[]) {
    change({
      ...value,
      queueAction: action,
      ...(action === "logout_all"
        ? { excludedUserKeys: keys, userKeys: [] }
        : { userKeys: keys, excludedUserKeys: [] }),
    });
  }
  return (
    <div className="queue-action-fields">
      <label>
        Action to perform
        <select
          disabled={disabled}
          value={action}
          onChange={(e) => {
            const next = e.target.value as QueueAction;
            change({ queueAction: next, userKeys: [], excludedUserKeys: [] });
            setExclude(false);
          }}
        >
          {Object.entries(queueActionLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">
        {action === "login_selected"
          ? "Explicitly logs the selected agents in. Agents already logged in are skipped."
          : action === "logout_selected"
            ? "Explicitly logs the selected agents out if they are in the preview roster."
            : "Logs out the agents present when the action is previewed. Agents can rejoin afterward."}{" "}
        This never toggles or closes the GoTo queue.
      </p>
      {action === "logout_all" && (
        <label className="checkbox-label">
          <input
            disabled={disabled}
            type="checkbox"
            checked={exclude}
            onChange={(e) => {
              setExclude(e.target.checked);
              if (!e.target.checked) select([]);
            }}
          />
          Keep selected agents logged in (exceptions)
        </label>
      )}
      {needsUsers && (
        <fieldset>
          <legend>
            {action === "logout_all" ? "Agents excluded from logout" : "Target agents"} ·{" "}
            {chosen.length} selected
          </legend>
          <input
            aria-label="Search target agents"
            type="search"
            placeholder="Search GoTo names or exact user keys"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="queue-selection-list">
            {matches.slice(0, 80).map((u) => (
              <label className="checkbox-label" key={u.userKey}>
                <input
                  disabled={disabled}
                  type="checkbox"
                  checked={chosen.includes(u.userKey)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...chosen, u.userKey]
                        : chosen.filter((k) => k !== u.userKey),
                    )
                  }
                />
                {u.name}
                <small>{u.userKey}</small>
              </label>
            ))}
          </div>
          {matches.length > 80 && <small>Showing the first 80 matches. Narrow the search.</small>}
          <div className="selection-actions">
            <button
              type="button"
              disabled={disabled || !matches.length}
              className="text-button"
              onClick={() => select([...new Set([...chosen, ...matches.map((u) => u.userKey)])])}
            >
              Select {matches.length} matching
            </button>
            <button
              type="button"
              disabled={disabled || !chosen.length}
              className="text-button"
              onClick={() => select([])}
            >
              Clear agents
            </button>
          </div>
          {chosen.length > 0 && (
            <details>
              <summary>Review selected agents</summary>
              <p>
                {chosen.map((key) => users.find((u) => u.userKey === key)?.name || key).join(", ")}
              </p>
            </details>
          )}
        </fieldset>
      )}
    </div>
  );
}
