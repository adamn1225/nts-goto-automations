"use client";
import { useEffect, useState } from "react";
import type { Directory } from "@/lib/directory";
import type { Queue } from "@/lib/types";

export function UserDirectory() {
  const [data, setData] = useState<Directory>(),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  async function load() {
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/directory", { cache: "no-store" });
      const d = await r.json();
      if (!r.ok)
        throw new Error(
          d.error === "AUTH_REQUIRED" ? "Your session expired. Sign in again." : d.error,
        );
      setData(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, []);
  const users =
    data?.users.filter((u) => {
      const matches = [
        u.name,
        u.email,
        u.userKey,
        u.status,
        ...u.roles,
        ...u.lines.flatMap((l) => [l.name, l.number, l.id]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase());
      return (
        matches &&
        (filter === "all" ||
          (filter === "admin" && u.admin === "yes") ||
          (filter === "unknown" && u.admin === "unknown") ||
          (filter === "offline" && !u.loggedInQueueIds.length))
      );
    }) || [];
  return (
    <>
      <div className="info-banner">
        <div>
          <strong>Everyone in the account, with queue logins shown separately</strong>
          <p>
            Admins remain visible. Admin roles mark a possible queue-policy exemption; no one is
            automatically added or removed. “Not logged in” does not prove someone is missing
            permanent queue eligibility.
          </p>
        </div>
      </div>
      {error && (
        <div role="alert" className="message error">
          {error}
          {data && " The previous directory remains visible below and may be stale."}
        </div>
      )}
      {data && (
        <>
          <div className="directory-stats">
            <div>
              <strong>{data.users.length}</strong>
              <span>Users returned</span>
            </div>
            <div>
              <strong>{data.users.filter((u) => u.admin === "yes").length}</strong>
              <span>With admin roles</span>
            </div>
            <div>
              <strong>
                {data.membershipComplete
                  ? data.users.filter((u) => !u.loggedInQueueIds.length).length
                  : "Unconfirmed"}
              </strong>
              <span>Not currently logged in</span>
            </div>
            <div>
              <strong>{data.queues.length}</strong>
              <span>Available queues</span>
            </div>
          </div>
          {data.warnings.map((w, i) => (
            <div className="message warning" key={i}>
              {w}
            </div>
          ))}
        </>
      )}
      <section className="panel">
        <div className="panel-title">
          <div>
            <span className="eyebrow">ACCOUNT DIRECTORY</span>
            <h2>All users</h2>
          </div>
          <button className="btn secondary" disabled={loading} onClick={() => void load()}>
            {loading ? "Loading…" : "Refresh users & queue logins"}
          </button>
        </div>
        <div className="directory-toolbar">
          <label>
            Search users
            <input
              type="search"
              placeholder="Name, email, extension, or user key"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            Show
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">All users</option>
              <option value="offline">No observed queue login</option>
              <option value="admin">With admin roles</option>
              <option value="unknown">Admin status unknown</option>
            </select>
          </label>
        </div>
        <div className="table-scroll">
          <table className="directory-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Extensions</th>
                <th>Account / admin status</th>
                <th>Current queue logins</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.userKey}>
                  <td>
                    <strong>{u.name}</strong>
                    {u.source === "connect" && (
                      <small className="block">Primary line label; person’s name unavailable</small>
                    )}
                    <small className="block">{u.email || "Email not supplied"}</small>
                    <code className="block">{u.userKey}</code>
                  </td>
                  <td>
                    {u.lines.length ? (
                      u.lines.map((l) => (
                        <div key={l.id}>
                          {l.number}
                          {l.primary ? " · Primary" : ""}
                          <small className="block">{l.name}</small>
                        </div>
                      ))
                    ) : (
                      <span className="muted">No line returned</span>
                    )}
                  </td>
                  <td>
                    <span className="badge">{u.status}</span>
                    <p className="directory-role">
                      {u.admin === "yes"
                        ? "Admin roles · possible exemption"
                        : u.admin === "no"
                          ? "No admin roles returned"
                          : "Admin status unknown"}
                    </p>
                    {u.roles.length > 0 && (
                      <details>
                        <summary>Show role evidence</summary>
                        <p>{u.roles.join(", ")}</p>
                      </details>
                    )}
                  </td>
                  <td>
                    {u.loggedInQueueIds.length ? (
                      u.loggedInQueueIds.map((id) => (
                        <span className="queue-chip" key={id}>
                          {data?.queues.find((q) => q.id === id)?.name || id}
                        </span>
                      ))
                    ) : (
                      <span className="muted">
                        {data?.membershipComplete
                          ? "Not logged in"
                          : "Not observed · coverage incomplete"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!users.length && (
          <div className="empty">
            <h3>{loading ? "Reading the account directory…" : "No users to display"}</h3>
            <p>
              {data
                ? "Adjust your search or filter."
                : "Connect GoTo and grant the directory scopes to list real account users."}
            </p>
          </div>
        )}
        <div className="panel-footer">
          <span>
            {users.length} shown{data ? ` of ${data.users.length} returned` : ""} ·{" "}
            {data?.accountUsersComplete
              ? "Account directory returned"
              : "Full account coverage not confirmed"}
          </span>
          <span>
            {data
              ? `Fetched ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" }).format(new Date(data.retrievedAt))} Eastern`
              : ""}
          </span>
        </div>
      </section>
    </>
  );
}

export function QueueCatalog({
  queues,
  allowlist,
  mode,
  writes,
  select,
  administrator,
  setAccess,
}: {
  queues: Queue[];
  allowlist: string[];
  mode: string;
  writes: boolean;
  select: (id: string) => void;
  administrator: boolean;
  setAccess: (ids: string[], allowed: boolean) => void;
}) {
  const [search, setSearch] = useState("");
  const visible = queues.filter((q) =>
    [q.name, q.extensionNumber, q.id, q.type]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <section className="panel queue-catalog">
      <div className="panel-title">
        <div>
          <span className="eyebrow">ACCOUNT INVENTORY</span>
          <h2>
            All available queues <span className="badge">{queues.length}</span>
          </h2>
        </div>
        <label>
          Find a queue
          <input
            type="search"
            placeholder="Name, extension, or ID"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>
      {mode === "live" && administrator && !allowlist.includes("*") && (
        <p className="padded muted">
          Choose which queues this app may change. Search first, then allow or block everything
          shown.{" "}
          <button
            className="text-button"
            disabled={!visible.length}
            onClick={() =>
              setAccess(
                visible.map((q) => q.id),
                true,
              )
            }
          >
            Allow {visible.length} shown
          </button>{" "}
          ·{" "}
          <button
            className="text-button"
            disabled={!visible.length}
            onClick={() =>
              setAccess(
                visible.map((q) => q.id),
                false,
              )
            }
          >
            Block {visible.length} shown
          </button>
        </p>
      )}
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Queue</th>
              <th>Extension</th>
              <th>Type</th>
              <th>App changes</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((q) => (
              <tr key={q.id}>
                <td>
                  <strong>{q.name}</strong>
                  <code className="block">{q.id}</code>
                </td>
                <td>{q.extensionNumber}</td>
                <td>{q.type}</td>
                <td>
                  <span
                    className={`badge ${mode === "demo" ? "amber" : (allowlist.includes("*") || allowlist.includes(q.id)) && writes ? "green" : "neutral"}`}
                  >
                    {mode === "demo"
                      ? "Simulated"
                      : (allowlist.includes("*") || allowlist.includes(q.id)) && writes
                        ? "Allowed"
                        : allowlist.includes(q.id)
                          ? "Allowed (writes off)"
                          : "Read only"}
                  </span>
                  {mode === "live" && administrator && !allowlist.includes("*") && (
                    <button
                      className="text-button"
                      onClick={() => setAccess([q.id], !allowlist.includes(q.id))}
                    >
                      {allowlist.includes(q.id) ? "Block" : "Allow"}
                    </button>
                  )}
                </td>
                <td>
                  <button
                    className="text-button"
                    onClick={() => {
                      select(q.id);
                      document
                        .getElementById("queue-roster")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                  >
                    View roster
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!visible.length && (
        <p className="padded muted">
          No queues returned or matching this search. Only queues readable by the connected GoTo
          account can appear.
        </p>
      )}
    </section>
  );
}
