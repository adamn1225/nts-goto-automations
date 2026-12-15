"use client";
import type { SchedulerStatus } from "@/lib/schedule-readiness";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import type { Audit, Evidence, Member, Mode, Plan, Queue, Run, Schedule } from "@/lib/types";
import { UserDirectory, QueueCatalog } from "./components/directory";
import { AccountSettings, OperatorAdmin } from "./components/operators";
import { AccountsPanel } from "./components/accounts";
import { HistoryPanel } from "./components/history";
import { AnswerSpeedPanel } from "./components/answer-speed";
import { HelpCenter } from "./components/help";

import { ScheduleCard } from "./components/schedules";
import { QueueControls } from "./components/queue-controls";
import { nextRun, runLabel } from "@/lib/schedule";
import {
  queueAction,
  queueActionLabels,
  actionConfirmation,
  type QueueActionOptions,
} from "@/lib/queue-actions";

type Tab =
  | "Queue controls"
  | "History"
  | "Queues"
  | "Users"
  | "Schedules"
  | "Pickup review"
  | "Support tools"
  | "Activity"
  | "Connection"
  | "Account"
  | "Operators"
  | "Help & support";
type Dashboard = {
  jobs: { id: string; status: string; detail?: string; scheduledAt: string; queueId: string }[];
  mode: Mode;
  canManageGoTo: boolean;
  authProvider: "local" | "supabase";
  operator: { id: string; label: string; role: "administrator" | "viewer" };
  readError?: string;
  nameWarning?: string;
  queues: Queue[];
  selected?: Queue;
  members: Member[];
  schedules: Schedule[];
  runs: Run[];
  audit: Audit[];
  evidence: Evidence[];
  worker?: { at: string; kind?: string };
  connection: { connected: boolean; scopes: string[] };
  writes: boolean;
  scheduler: SchedulerStatus;
  allowlist: string[];
  oauthConfigured: boolean;
};
const tabs: Tab[] = [
  "Queues",
  "Queue controls",
  "Users",
  "History",
  "Schedules",
  "Pickup review",
  "Support tools",
  "Activity",
  "Connection",
  "Account",
  "Operators",
  "Help & support",
];
const paths: Record<string, string> = {
  Queues: "M4 5h16v5H4z M4 14h16v5H4z M8 7h.01 M8 16h.01",
  Schedules: "M8 3v4 M16 3v4 M4 10h16 M5 5h14v16H5z M8 14h3 M8 17h7",
  "Pickup review": "M4 20V10 M10 20V4 M16 20v-7 M22 20H2",
  "Support tools": "m14 6 4-4a6 6 0 0 1-7 8L4 18a2 2 0 0 1-3-3l8-7a6 6 0 0 1 8-7l-4 4z",
  Activity: "M3 12h4l3-8 4 16 3-8h4",
  Connection: "M9 7V3 M15 7V3 M6 7h12v5a6 6 0 0 1-12 0z M12 18v4",
  refresh: "M20 8a8 8 0 1 0 0 8 M20 3v5h-5",
  clock: "M12 8v5l3 2 M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0",
  check: "m5 12 4 4L19 6",
  shield: "M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6z M8 12l3 3 5-6",
  logout: "M10 4H3v16h7 M8 12h14 M17 7l5 5-5 5",
  plus: "M12 4v16 M4 12h16",
  close: "m6 6 12 12 M6 18 18 6",
  info: "M12 11v6 M12 7h.01 M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0",
};
function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        d={
          name === "Users"
            ? "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M20 8a3 3 0 0 1 0 6 M22 21v-2a4 4 0 0 0-3-3.9"
            : name === "Help & support"
              ? "M12 5C8 2 4 3 2 4v16c4-2 7-1 10 1 3-2 6-3 10-1V4c-3-1-6-2-10 1z M12 5v16"
              : paths[name] || paths.info
        }
      />
    </svg>
  );
}
async function api<T>(payload?: unknown, queue?: string): Promise<T> {
  const response = await fetch(
    `/api/control${queue ? `?queue=${encodeURIComponent(queue)}` : ""}`,
    payload
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      : { cache: "no-store" },
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}
const time = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(iso));
function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <Icon name="info" size={26} />
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

export default function Home() {
  const [tab, setTab] = useState<Tab>("Queues"),
    [data, setData] = useState<Dashboard>(),
    [queueId, setQueueId] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [auth, setAuth] = useState(false),
    [password, setPassword] = useState("");
  const [email, setEmail] = useState(""),
    [loginProvider, setLoginProvider] = useState("local"),
    [loginMode, setLoginMode] = useState<string>();
  useEffect(() => {
    void fetch("/api/session")
      .then((r) => r.json())
      .then((d) => {
        setLoginProvider(d.provider);
        setLoginMode(d.mode);
      })
      .catch(() => {});
  }, []);
  const [now, setNow] = useState(0),
    [clock, setClock] = useState(""),
    [plan, setPlan] = useState<Plan>(),
    [confirmation, setConfirmation] = useState(""),
    [memberDialog, setMemberDialog] = useState(false),
    [userKey, setUserKey] = useState("");
  const [threshold, setThreshold] = useState(500),
    [reportText, setReportText] = useState(""),
    [conversation, setConversation] = useState("");
  const [support, setSupport] = useState<{ devices: Record<string, string>[]; note: string }>(),
    [filter, setFilter] = useState(""),
    [extension, setExtension] = useState(""),
    [routing, setRouting] = useState<unknown>();
  const [scheduleId, setScheduleId] = useState("");
  const authRef = useRef(false);
  useEffect(() => {
    authRef.current = auth;
  }, [auth]);
  const refresh = useCallback(async () => {
    try {
      const d = await api<Dashboard>(undefined, queueId);
      setData(d);
      setAuth(false);
    } catch (e) {
      const m = (e as Error).message;
      if (m === "AUTH_REQUIRED") setAuth(true);
      else setError(m);
    }
  }, [queueId]);
  useEffect(() => {
    const start = setTimeout(() => void refresh(), 0);
    // Don't keep polling a signed-out session; it only produces 401s.
    const timer = setInterval(() => {
      if (!authRef.current) void refresh();
    }, 30_000);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    const update = () => {
      setNow(Date.now());
      setClock(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York",
          weekday: "short",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short",
        }).format(new Date()),
      );
    };
    update();
    const timer = setInterval(update, 30_000);
    return () => clearInterval(timer);
  }, []);
  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function login(e: FormEvent) {
    e.preventDefault();
    await act(async () => {
      const r = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setPassword("");
    });
  }
  const q = data?.selected,
    canWrite =
      data?.operator.role === "administrator" &&
      (!queueId || q?.id === queueId) &&
      (data?.mode === "demo" ||
        !!(
          !data?.readError &&
          data?.writes &&
          q &&
          (data.allowlist.includes("*") || data.allowlist.includes(q.id))
        ));
  const workerActive =
    !!data?.worker &&
    now - Date.parse(data.worker.at) < (data.worker.kind === "netlify" ? 150_000 : 45_000);
  const enabled = data?.schedules.filter((s) => s.enabled).length || 0;
  const next = data && now ? nextRun(data.schedules, new Date(now)) : undefined;
  const previewAgents = (options: QueueActionOptions = {}) =>
    q &&
    void act(async () => {
      setPlan(await api<Plan>({ action: "preview", queueId: q.id, ...options }));
      setConfirmation("");
    });
  const resetPreview = () => previewAgents();
  return (
    <div className="shell">
      <aside className="sidebar">
        <Link className="brand" href="/">
          <span className="brand-mark">N</span>
          <span>
            NTS<small>QUEUE OPERATIONS</small>
          </span>
        </Link>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          {tabs
            .filter((t) => t !== "Operators" || data?.operator.role === "administrator")
            .map((t) => (
              <button
                key={t}
                aria-label={t}
                title={t}
                className={`nav-item ${tab === t ? "active" : ""}`}
                onClick={() => setTab(t)}
              >
                <Icon name={t} />
                <span>{t}</span>
              </button>
            ))}
        </nav>
        <div className="sidebar-note">
          <Icon name="shield" />
          <strong>Controlled by your team</strong>
          <p>One-time resets. Brokers can log back in when they’re ready.</p>
        </div>
        <div className="workspace-user">
          <span className="avatar">NT</span>
          <div>
            {data?.operator.label || "NTS operations"}
            <small>{data?.operator.role || "Administrator workspace"}</small>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div>
            Operations <span>/</span> <strong>{tab}</strong>
          </div>
          <div className="top-right">
            <span className="clock">
              <Icon name="clock" size={16} />
              {clock || "Eastern time"}
            </span>
            <Badge tone={(data?.mode || loginMode) === "live" ? "green" : "amber"}>
              {(data?.mode || loginMode) === "live"
                ? "LIVE MODE"
                : loginMode === "demo"
                  ? "DEMO WORKSPACE"
                  : "CONNECTING"}
            </Badge>
          </div>
        </header>
        <main>
          {error && (
            <div role="alert" className="message error">
              <Icon name="info" />
              {error}
              <button aria-label="Dismiss error" onClick={() => setError("")}>
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div role="status" className="message success">
              <Icon name="check" />
              {notice}
            </div>
          )}
          {auth ? (
            <section className="panel login">
              <span className="eyebrow">ADMINISTRATOR ACCESS</span>
              <h1>Sign in to queue operations</h1>
              <p>
                {loginProvider === "supabase"
                  ? "Sign in with your approved operator account. Either NTS email domain works with the same name before @."
                  : "Use ADMIN_PASSWORD from this project’s .env file. The .env.example file is a template and is not loaded."}
              </p>
              <form onSubmit={login}>
                {loginProvider === "supabase" && (
                  <label>
                    Email
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  Password
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </label>
                <button className="btn primary" disabled={busy}>
                  Sign in
                </button>
              </form>
            </section>
          ) : !data ? (
            <Empty title="Opening your workspace">Loading queue configuration…</Empty>
          ) : (
            <>
              {data.readError && (
                <div role="alert" className="message error">
                  GoTo roster unavailable: {data.readError} Reconnect on the Connection tab if
                  needed.
                </div>
              )}
              {data.operator.role === "viewer" && (
                <div className="info-banner">
                  Read-only operator access. Contact an application administrator for changes or
                  GoTo connection management.
                </div>
              )}
              {data.mode === "demo" && (
                <div className="demo-strip">
                  <i />
                  <strong>Demo mode</strong>
                  <span>Queue members and actions are simulated.</span>
                  <button onClick={() => setTab("Connection")}>Set up GoTo connection</button>
                </div>
              )}
              <div className="page-heading">
                <div>
                  <span className="eyebrow">NTS / GOTO CONNECT</span>
                  <h1>{tab === "Queues" ? "Keep the right people on the line." : tab}</h1>
                  <p>
                    {
                      {
                        "Queue controls":
                          "Explicit agent actions, queue metadata, historical analytics and API capabilities.",
                        History: "Completed calls, queue visits, and reports for pickup review.",
                        Users:
                          "Browse account users, admin-role evidence, extensions, and current queue logins.",
                        "Help & support":
                          "Guides for daily operations, troubleshooting, and new operators.",
                        Queues: "A clear view of your queues, with a fresh start for every shift.",
                        Schedules:
                          "Choose an explicit agent action, time, target queues and recurrence.",
                        "Pickup review":
                          "Review answering patterns with the context behind every observation.",
                        "Support tools":
                          "Inspect devices and extension routing without changing configuration.",
                        Activity: "What ran, who was affected, and what GoTo confirmed.",
                        Connection: "Verify your test queue before the first live reset.",
                        Account: "Change your password.",
                        Operators: "Create and manage sign-in accounts for your team.",
                      }[tab]
                    }
                  </p>
                </div>
                <button className="btn secondary" disabled={busy} onClick={() => void act(refresh)}>
                  <Icon name="refresh" size={17} />
                  Refresh
                </button>
              </div>
              {tab === "Queue controls" && (
                <QueueControls
                  queue={q}
                  queues={data.queues}
                  select={setQueueId}
                  canWrite={!!canWrite}
                  busy={busy}
                  preview={previewAgents}
                  history={() => setTab("History")}
                />
              )}
              {tab === "Users" && <UserDirectory />}
              {tab === "Help & support" && <HelpCenter />}
              {tab === "Account" &&
                (data.authProvider === "supabase" ? (
                  <AccountSettings email={data.operator.label} />
                ) : (
                  <p className="padded muted">
                    Password changes are available when sign-in uses Supabase accounts.
                  </p>
                ))}
              {tab === "Operators" &&
                (data.authProvider === "supabase" ? (
                  <OperatorAdmin meId={data.operator.id} />
                ) : (
                  <p className="padded muted">
                    Account management is available when sign-in uses Supabase accounts.
                  </p>
                ))}
              {tab === "History" && (
                <HistoryPanel
                  queues={data.queues}
                  administrator={data.operator.role === "administrator"}
                  review={() => {
                    void refresh();
                    setTab("Pickup review");
                  }}
                />
              )}
              {tab === "Queues" && (
                <>
                  <div className="stat-grid">
                    <Stat
                      label="Next scheduled run"
                      value={next ? runLabel(next.at, new Date(now)) : "None"}
                      detail={
                        next
                          ? `${next.schedule.label} · ${next.schedule.queueIds.length} ${next.schedule.queueIds.length === 1 ? "queue" : "queues"} · Eastern`
                          : "No enabled schedules"
                      }
                      icon="Schedules"
                    />
                    <Stat
                      label="Enabled schedules"
                      value={String(enabled)}
                      detail={`${data.schedules.length} configured · Eastern time`}
                      icon="Schedules"
                    />
                    <Stat
                      label="Schedule worker"
                      value={workerActive ? "Running" : "Stopped"}
                      detail={
                        workerActive
                          ? "Recent heartbeat received"
                          : "Start the worker to run schedules"
                      }
                      icon="Activity"
                    />
                    <Stat
                      label="Last reset"
                      value={data.runs[0]?.status || "No runs yet"}
                      detail={
                        data.runs[0]
                          ? time(data.runs[0].createdAt)
                          : "Start with a test queue preview"
                      }
                      icon="shield"
                    />
                  </div>
                  <QueueCatalog
                    queues={data.queues}
                    allowlist={data.allowlist}
                    writes={data.writes}
                    mode={data.mode}
                    select={setQueueId}
                    administrator={data.operator.role === "administrator"}
                    setAccess={(queueIds, allowed) =>
                      void act(async () => {
                        const r = await fetch("/api/control", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "queue-access", queueIds, allowed }),
                        });
                        const result = await r.json();
                        if (!r.ok)
                          throw new Error(result.error || "Could not update queue access.");
                        setNotice(
                          `${result.changed} queue(s) updated.` + (result.notification || ""),
                        );
                      })
                    }
                  />
                  {data.nameWarning && (
                    <div className="message warning" role="status">
                      {data.nameWarning}
                    </div>
                  )}
                  <div className="queue-layout" id="queue-roster">
                    <section className="panel roster">
                      <div className="panel-title">
                        <div>
                          <span className="eyebrow">QUEUE MEMBERSHIP</span>
                          <h2>Who’s taking calls</h2>
                        </div>
                        <Badge tone="green">
                          {data.readError ? "Unavailable" : `${data.members.length} logged in`}
                        </Badge>
                      </div>
                      <div className="queue-selector">
                        <label>
                          Selected queue
                          <select
                            value={q?.id || ""}
                            onChange={(e) => setQueueId(e.target.value)}
                            disabled={!data.queues.length}
                          >
                            {data.queues.map((queue) => (
                              <option value={queue.id} key={queue.id}>
                                {queue.name} · Ext {queue.extensionNumber}
                              </option>
                            ))}
                            {!data.queues.length && <option value="">No queues available</option>}
                          </select>
                        </label>
                        <Badge>EXT {q?.extensionNumber || "—"}</Badge>
                      </div>
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Broker</th>
                              <th>Queue status</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.members.map((m, i) => (
                              <tr key={m.userKey}>
                                <td>
                                  <div className="person">
                                    <span className={`avatar tone-${i % 3}`}>
                                      {(m.name || m.userKey)
                                        .split(" ")
                                        .map((s) => s[0])
                                        .slice(0, 2)
                                        .join("")}
                                    </span>
                                    <div>
                                      <strong>{m.name || "GoTo user"}</strong>
                                      <small>
                                        {data.mode === "demo" ? "Simulated member" : m.userKey}
                                      </small>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  <span className="membership-status">
                                    <i />
                                    Logged in
                                  </span>
                                </td>
                                <td>
                                  <button
                                    className="text-button"
                                    disabled={busy || !canWrite}
                                    onClick={() => {
                                      setUserKey(m.userKey);
                                      setMemberDialog(true);
                                    }}
                                  >
                                    Manage
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {data.readError ? (
                        <Empty title="Roster unavailable">
                          Refresh or reconnect GoTo. A failed read is not an empty queue.
                        </Empty>
                      ) : (
                        !data.members.length && (
                          <Empty title="No brokers logged in">
                            Brokers can rejoin in GoTo when they’re ready to receive calls.
                          </Empty>
                        )
                      )}
                      <div className="panel-footer">
                        <span>Roster refreshes every 30 seconds</span>
                        <button
                          className="text-button"
                          disabled={!q || !canWrite || busy}
                          onClick={() => {
                            setUserKey("");
                            setMemberDialog(true);
                          }}
                        >
                          Log a user in
                        </button>
                      </div>
                    </section>
                    <div className="right-stack">
                      <section className="reset-card">
                        <span className="card-icon">
                          <Icon name="logout" size={24} />
                        </span>
                        <Badge tone="dark">ONE-TIME RESET</Badge>
                        <h2>A clean start for the next shift.</h2>
                        <p>
                          Log out the brokers in your preview. Anyone staying on can log back in
                          themselves.
                        </p>
                        <button
                          className="btn mint"
                          disabled={!q || !canWrite || busy}
                          onClick={resetPreview}
                        >
                          Preview logout of current agents
                        </button>
                        <small>
                          Applies to all assigned devices. Review the roster before running.
                        </small>
                      </section>
                      <section className="panel mini">
                        <div className="inline-title">
                          <Icon name="Schedules" />
                          <h3>Your schedule, your rules</h3>
                        </div>
                        <p>
                          Usually 5pm on weekdays. Add any time or day. Weekend blast ring remains
                          configured in GoTo.
                        </p>
                        <button className="text-button" onClick={() => setTab("Schedules")}>
                          Manage schedules
                        </button>
                      </section>
                    </div>
                  </div>
                  <section className="panel recent">
                    <div className="panel-title">
                      <div>
                        <span className="eyebrow">RECENT ACTIVITY</span>
                        <h2>Every reset has a record</h2>
                      </div>
                      <button className="text-button" onClick={() => setTab("Activity")}>
                        View activity
                      </button>
                    </div>
                    {data.runs.length ? (
                      <RunList runs={data.runs.slice(0, 3)} />
                    ) : (
                      <div className="quiet-empty">
                        <Icon name="Activity" />
                        <p>No agent actions yet. Your first preview is a good place to start.</p>
                      </div>
                    )}
                  </section>
                </>
              )}
              {tab === "Schedules" && (
                <>
                  <div className="info-banner">
                    <Icon name="clock" />
                    <div>
                      <strong>All times use America/New_York</strong>
                      <p>
                        Daylight saving is automatic. Each schedule performs its explicit
                        login/logout action once at each due time. A schedule switch never toggles
                        the GoTo queue. Brokers can rejoin after a logout.
                      </p>
                    </div>
                    <Badge tone={workerActive ? "green" : "amber"}>
                      Worker {workerActive ? "running" : "stopped"}
                    </Badge>
                  </div>
                  {(!data.scheduler.enabled || !data.scheduler.writesEnabled) && (
                    <div className="message warning" role="status">
                      <div>
                        <strong>Automatic execution is not ready on this deployment</strong>
                        <p>
                          {!data.scheduler.enabled && "The schedule worker is disabled. "}
                          {data.mode === "live" &&
                            !data.scheduler.writesEnabled &&
                            "Live GoTo changes are disabled. "}
                          A saved time alone does not activate a schedule. Each rule must also be
                          ON, its queues allowed, and the worker running. Server environment changes
                          require a restart or Netlify redeployment.
                        </p>
                      </div>
                    </div>
                  )}
                  {(() => {
                    const ordered = [...data.schedules].sort(
                      (x, y) => Number(y.enabled) - Number(x.enabled),
                    );
                    const s = ordered.find((x) => x.id === scheduleId) ?? ordered[0];
                    return (
                      <div className="schedule-layout">
                        <nav className="schedule-list" aria-label="Schedules">
                          {ordered.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className={`schedule-list-item ${item.id === s?.id ? "active" : ""} ${item.enabled ? "" : "disabled"}`}
                              onClick={() => setScheduleId(item.id)}
                            >
                              <span className="schedule-list-name">{item.label || "Untitled"}</span>
                              <span className="schedule-list-meta">
                                {item.enabled ? "ON" : "OFF"} · {item.time}
                              </span>
                            </button>
                          ))}
                          {!ordered.length && <p className="muted">No schedules yet.</p>}
                        </nav>
                        <div className="schedule-grid">
                          {s && (
                            <ScheduleCard
                              key={JSON.stringify(s)}
                              schedule={s}
                              scheduler={data.scheduler}
                              queues={data.queues}
                              busy={busy || data.operator.role === "viewer"}
                              save={(value) =>
                                void act(async () => {
                                  const result = await api<{ notification?: string }>({
                                    action: "schedule",
                                    schedule: value,
                                  });
                                  setNotice(
                                    (value.enabled
                                      ? "Schedule saved ON. Check the worker heartbeat before testing."
                                      : "Schedule saved OFF. It will not run automatically.") +
                                      (result.notification || ""),
                                  );
                                })
                              }
                              remove={() =>
                                void act(async () => {
                                  const result = await api<{ notification?: string }>({
                                    action: "schedule-delete",
                                    id: s.id,
                                  });
                                  setNotice("Schedule removed." + (result.notification || ""));
                                })
                              }
                            />
                          )}
                        </div>
                      </div>
                    );
                  })()}
                  <button
                    className="btn secondary"
                    disabled={busy || data.operator.role === "viewer"}
                    onClick={() =>
                      void act(async () => {
                        const id = crypto.randomUUID();
                        setScheduleId(id);
                        await api({
                          action: "schedule",
                          schedule: {
                            id,
                            label: "New queue reset",
                            time: "17:00",
                            days: [1, 2, 3, 4, 5],
                            queueIds: q ? [q.id] : [],
                            enabled: false,
                          },
                        });
                      })
                    }
                  >
                    <Icon name="plus" size={17} />
                    Add an agent-action schedule
                  </button>
                  <p className="footnote">
                    Netlify runs cloud schedules without this browser or your computer. Local
                    workers require an always-on host. Missed minutes are not replayed later.
                    Equivalent actions for the same queue/time/date are deduplicated. Conflicting
                    login/logout actions must use different times.
                  </p>
                </>
              )}
              {tab === "Pickup review" && (
                <>
                  <div className="info-banner">
                    <Icon name="shield" />
                    <div>
                      <strong>Timing is a review signal, not proof of auto answer.</strong>
                      <p>
                        Provider-observed intervals can be affected by network behavior, devices,
                        transfers, and missing events. Queue context does not establish which queue
                        offered each participant.
                      </p>
                    </div>
                  </div>
                  <AnswerSpeedPanel queues={data.queues} />
                  <button
                    className="btn primary"
                    style={{ marginBottom: 18 }}
                    onClick={() => setTab("History")}
                  >
                    Load calls from history
                  </button>
                  <div className="review-layout">
                    <section className="panel">
                      <div className="panel-title">
                        <div>
                          <span className="eyebrow">PARTICIPANT OBSERVATIONS</span>
                          <h2>From ringing to connected</h2>
                        </div>
                        <label className="threshold">
                          Review below (ms)
                          <input
                            type="number"
                            min="1"
                            max="10000"
                            value={threshold}
                            onChange={(e) => setThreshold(Math.max(1, Number(e.target.value)))}
                          />
                        </label>
                      </div>
                      {data.evidence.length ? (
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>Participant</th>
                                <th>Interval</th>
                                <th>Review</th>
                              </tr>
                            </thead>
                            <tbody>
                              {data.evidence.map((e, i) => (
                                <tr key={`${e.conversationSpaceId}-${e.participantId}-${i}`}>
                                  <td>
                                    <strong>{e.name}</strong>
                                    <small className="block">{e.lineId}</small>
                                  </td>
                                  <td className="number">
                                    {e.delayMs === undefined
                                      ? "Unavailable"
                                      : `${(e.delayMs / 1000).toFixed(3)} s`}
                                  </td>
                                  <td>
                                    <Badge
                                      tone={
                                        e.quality === "incomplete"
                                          ? "neutral"
                                          : (e.delayMs || 0) < threshold
                                            ? "amber"
                                            : "green"
                                      }
                                    >
                                      {e.quality === "incomplete"
                                        ? "Incomplete"
                                        : (e.delayMs || 0) < threshold
                                          ? "Review timing"
                                          : "Observed"}
                                    </Badge>
                                    <details>
                                      <summary>Evidence details</summary>
                                      <p>Conversation: {e.conversationSpaceId}</p>
                                      <p>
                                        Ringing: {e.ringingAt || "Not observed"}
                                        <br />
                                        Connected: {e.connectedAt || "Not observed"}
                                      </p>
                                      <p>Queue context: {e.queueIds.join(", ") || "None"}</p>
                                      <p>
                                        {e.notes.join(" · ") ||
                                          "No detected sequence gaps. Timing alone does not identify an answer method."}
                                      </p>
                                      <p>
                                        Device: {e.deviceId || "Not supplied"}. Device ID is
                                        deprecated in live Call Events.
                                      </p>
                                    </details>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <Empty title="No observations imported">
                          No detailed reports have been analyzed yet. Open History to load real
                          calls, then choose Analyze report.
                        </Empty>
                      )}
                      {data.evidence.length > 0 && (
                        <div className="panel-footer">
                          <span>{data.evidence.length} observations · No automatic penalties</span>
                          <button
                            className="text-button"
                            onClick={() => {
                              const url = URL.createObjectURL(
                                new Blob([JSON.stringify(data.evidence, null, 2)], {
                                  type: "application/json",
                                }),
                              );
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = "pickup-observations.json";
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                          >
                            Export observations
                          </button>
                        </div>
                      )}
                    </section>
                    <section className="panel import-panel">
                      <h3>Add a completed call report</h3>
                      <p>
                        Paste the JSON from GoTo’s detailed report endpoint. Only participant timing
                        and identifiers are retained.
                      </p>
                      <label>
                        Detailed report JSON
                        <textarea
                          value={reportText}
                          onChange={(e) => setReportText(e.target.value)}
                          placeholder='{"conversationSpaceId": "…", "callStates": […]}'
                          rows={7}
                        />
                      </label>
                      <button
                        className="btn primary"
                        disabled={busy || !reportText.trim()}
                        onClick={() =>
                          void act(async () => {
                            await api({ action: "report-import", report: JSON.parse(reportText) });
                            setReportText("");
                            setNotice(
                              "Report analyzed. Review its data quality before interpreting timing.",
                            );
                          })
                        }
                      >
                        Analyze report
                      </button>
                      {data.mode === "demo" && (
                        <button
                          className="btn secondary"
                          disabled={busy}
                          onClick={() =>
                            void act(async () => {
                              await api({ action: "report-sample" });
                              setNotice(
                                "Illustrative sample added; it does not represent a real broker.",
                              );
                            })
                          }
                        >
                          Load illustrative sample
                        </button>
                      )}
                      {data.mode === "live" && (
                        <>
                          <label>
                            Conversation space ID
                            <input
                              value={conversation}
                              onChange={(e) => setConversation(e.target.value)}
                            />
                          </label>
                          <button
                            className="btn secondary"
                            disabled={busy || !conversation}
                            onClick={() =>
                              void act(async () => {
                                await api({
                                  action: "report-fetch",
                                  conversationSpaceId: conversation,
                                });
                                setNotice("Report retrieved and analyzed.");
                              })
                            }
                          >
                            Fetch from GoTo
                          </button>
                          <small>Requires cr.v1.read.</small>
                        </>
                      )}
                    </section>
                  </div>
                  <section className="panel guidance">
                    <h3>Make allocation fair at the source</h3>
                    <p>
                      Sequential or round-robin distribution after 5pm removes the advantage of
                      winning a simultaneous ring. If blast ring must remain, combine repeated
                      timing patterns with approved device configuration checks and a controlled
                      test. Ask GoTo support which provisioning and answer-source logs are
                      available.
                    </p>
                    <a
                      href="https://developer.goto.com/GoToConnect/#tag/Call-Events-Overview"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Call Events reference
                    </a>
                  </section>
                </>
              )}
              {tab === "Support tools" && (
                <>
                  <div className="review-layout">
                    <section className="panel">
                      <div className="panel-title">
                        <div>
                          <span className="eyebrow">READ-ONLY TOOLS</span>
                          <h2>Device inventory</h2>
                        </div>
                        <button
                          className="btn secondary"
                          disabled={busy}
                          onClick={() =>
                            void act(async () => {
                              setSupport(await api({ action: "support" }));
                            })
                          }
                        >
                          Load devices
                        </button>
                      </div>
                      <div className="padded">
                        <label>
                          Find a device
                          <input
                            placeholder="Name, model, user key, or device ID"
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                          />
                        </label>
                      </div>
                      {support ? (
                        <>
                          <p className="padded muted">{support.note}</p>
                          <div className="table-scroll">
                            <table>
                              <thead>
                                <tr>
                                  <th>Device</th>
                                  <th>Model</th>
                                  <th>User key</th>
                                  <th>Extension</th>
                                </tr>
                              </thead>
                              <tbody>
                                {support.devices
                                  .filter((d) =>
                                    Object.values(d)
                                      .join(" ")
                                      .toLowerCase()
                                      .includes(filter.toLowerCase()),
                                  )
                                  .map((d) => (
                                    <tr key={d.id}>
                                      <td>
                                        <strong>{d.name || "Unnamed device"}</strong>
                                        <small className="block">
                                          Device ID: {d.id}
                                          <br />
                                          MAC: {d.macAddress}
                                        </small>
                                      </td>
                                      <td>{d.modelName || "Not supplied"}</td>
                                      <td>{d.assignedUserKey || "Unassigned"}</td>
                                      <td>
                                        {d.extensionId ? (
                                          <>
                                            <strong>Ext {d.extensionNumber}</strong>
                                            <small className="block">
                                              Extension ID: {d.extensionId}
                                            </small>
                                            <button
                                              type="button"
                                              className="btn secondary"
                                              onClick={() => setExtension(d.extensionId)}
                                            >
                                              Use for routing
                                            </button>
                                          </>
                                        ) : (
                                          "Not found"
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      ) : (
                        <Empty title="Inspect without changing configuration">
                          Load inventory to find the model and assigned user key.
                        </Empty>
                      )}
                    </section>
                    <section className="panel import-panel">
                      <h3>Extension routing</h3>
                      <p>
                        Inspect find-me/follow-me settings using the extension’s resource ID, which
                        differs from its dialable number.
                      </p>
                      <label>
                        Extension resource ID
                        <input
                          value={extension}
                          onChange={(e) => setExtension(e.target.value)}
                          placeholder="Extension UUID"
                        />
                      </label>
                      <button
                        className="btn primary"
                        disabled={busy || !extension}
                        onClick={() =>
                          void act(async () => {
                            setRouting(await api({ action: "find-me", extensionId: extension }));
                          })
                        }
                      >
                        Inspect routing
                      </button>
                      {routing !== undefined && <pre>{JSON.stringify(routing, null, 2)}</pre>}
                    </section>
                  </div>
                  <section className="panel guidance">
                    <h3>Auto answer on desk phones</h3>
                    <p>
                      Inventory and button configuration do not establish a phone’s auto-answer
                      state. Check approved provisioning or the device itself. These support tools
                      do not change routing, reboot phones, or resync devices.
                    </p>
                  </section>
                </>
              )}
              {tab === "Activity" && (
                <>
                  {!!data.jobs?.length && (
                    <section className="panel padded">
                      <h2>Background resets</h2>
                      {data.jobs.map((j) => (
                        <div className="audit-row" key={j.id}>
                          <span>{time(j.scheduledAt)}</span>
                          <strong>{j.status}</strong>
                          <p>
                            {j.detail || `Queue ${j.queueId}`} · {j.id}
                          </p>
                        </div>
                      ))}
                    </section>
                  )}
                  <section className="panel">
                    <div className="panel-title">
                      <div>
                        <span className="eyebrow">RESET RUNS</span>
                        <h2>Outcomes, user by user</h2>
                      </div>
                    </div>
                    {data.runs.length ? (
                      <RunList runs={data.runs} />
                    ) : (
                      <Empty title="No reset runs yet">Preview a queue reset to begin.</Empty>
                    )}
                  </section>
                  <section className="panel recent">
                    <div className="panel-title">
                      <h2>Audit trail</h2>
                      <Badge>{data.mode}</Badge>
                    </div>
                    <div className="audit-list">
                      {data.audit.map((a) => (
                        <div className="audit-row" key={a.id}>
                          <span>{time(a.at)}</span>
                          <strong>{a.action}</strong>
                          <p>{a.detail}</p>
                        </div>
                      ))}
                      {!data.audit.length && (
                        <p className="padded muted">Changes will appear here.</p>
                      )}
                    </div>
                  </section>
                </>
              )}
              {tab === "Connection" && (
                <div className="connection-grid">
                  <AccountsPanel canManage={data.canManageGoTo} />
                  <section className="panel import-panel">
                    <span className="eyebrow">GOTO AUTHORIZATION</span>
                    <h2>
                      {data.connection.connected
                        ? "Administrator connected"
                        : "Ready for a test connection"}
                    </h2>
                    <p>
                      Start with GoTo TEST QUEUE, extension 180. Discover its actual queue UUID and
                      place that ID in the server’s allowlist.
                    </p>
                    <dl>
                      {[
                        ["Workspace", data.mode],
                        ["Application sign-in", data.authProvider],
                        ["Operator role", data.operator.role],
                        [
                          "GoTo authorization",
                          data.connection.connected ? "Connected" : "Not connected",
                        ],
                        [
                          "Live changes",
                          data.mode === "live" && data.writes
                            ? "Enabled for allowed IDs"
                            : "Disabled",
                        ],
                        [
                          "Allowed queue IDs",
                          data.allowlist.includes("*")
                            ? "All queues"
                            : String(data.allowlist.length),
                        ],
                        ["OAuth client", data.oauthConfigured ? "Configured" : "Setup required"],
                      ].map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                    {data.mode === "live" && data.oauthConfigured && data.canManageGoTo && (
                      <a className="btn primary" href="/api/oauth/start">
                        {data.connection.connected
                          ? "Reconnect GoTo"
                          : "Connect GoTo administrator"}
                      </a>
                    )}
                    <h3>Granted scopes</h3>
                    <div className="scope-list">
                      {data.connection.scopes.length ? (
                        data.connection.scopes.map((s) => <code key={s}>{s}</code>)
                      ) : (
                        <p>No live authorization in this workspace.</p>
                      )}
                    </div>
                    {(data.mode === "live" || data.authProvider === "supabase") && (
                      <button
                        className="btn secondary"
                        onClick={() =>
                          void act(async () => {
                            await fetch("/api/session", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ action: "logout" }),
                            });
                            setData(undefined);
                          })
                        }
                      >
                        Sign out
                      </button>
                    )}
                  </section>
                  <section className="panel import-panel">
                    <h3>Before the first live reset</h3>
                    <ol className="setup-list">
                      <li>Set the server environment and administrator password.</li>
                      <li>Register the OAuth callback and authorize a GoTo admin.</li>
                      <li>Discover extension 180 and verify its queue UUID.</li>
                      <li>Allow that ID, enable live changes, and preview its roster.</li>
                      <li>Test app, Yealink, active-call, and rejoin behavior.</li>
                      <li>
                        Enable the cloud scheduler or run a local worker, then enable a tested
                        schedule.
                      </li>
                    </ol>
                    <p>
                      GoTo’s login docs say both “all devices” and “GoTo app only.” Verify this
                      inconsistency on your test phones.
                    </p>
                    <a
                      href="https://developer.goto.com/GoToConnect/#tag/Call-Queues"
                      target="_blank"
                      rel="noreferrer"
                    >
                      GoTo queue API reference
                    </a>
                    {data.mode === "demo" && (
                      <button
                        className="btn secondary"
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            await api({ action: "demo-restore" });
                            setNotice("Demo roster restored.");
                          })
                        }
                      >
                        Restore demo roster
                      </button>
                    )}
                  </section>
                </div>
              )}
              <footer>
                National Transport Services{" "}
                <span>
                  Queue Operations · {data.mode === "demo" ? "Simulated workspace" : "GoTo Connect"}
                </span>
              </footer>
            </>
          )}
        </main>
      </div>
      {plan && (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="reset-title">
            <div className="panel-title">
              <h2 id="reset-title">Review agent changes</h2>
              <button
                className="icon-button"
                aria-label="Close reset preview"
                disabled={busy}
                onClick={() => setPlan(undefined)}
              >
                <Icon name="close" />
              </button>
            </div>
            <p>
              <strong>
                {plan.queue.name} · Ext {plan.queue.extensionNumber}
              </strong>
            </p>
            <p>
              <strong>{queueActionLabels[queueAction(plan)]}</strong>
            </p>
            <p>
              {queueAction(plan) === "login_selected"
                ? `Log in ${plan.members.length} explicitly selected agent(s). Agents already logged in are skipped.`
                : `Log out ${plan.members.length} agent(s) in this exact preview. Agents who join later are not included.`}{" "}
              {plan.excludedUserKeys?.length
                ? `${plan.excludedUserKeys.length} agent(s) excluded from logout.`
                : ""}{" "}
              This does not close the queue, toggle its state or change incoming-call routing.
            </p>
            {plan.nameWarning && <p className="message warning">{plan.nameWarning}</p>}
            <ul className="preview-members">
              {plan.members.map((m) => (
                <li key={m.userKey}>{m.name || m.userKey}</li>
              ))}
            </ul>
            <p className="muted">
              Preview expires after two minutes. Active-call behavior must be tested.
            </p>
            <label>
              Type {actionConfirmation(plan, plan.queue.extensionNumber)}
              <input
                autoFocus
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <div className="dialog-actions">
              <button className="btn secondary" disabled={busy} onClick={() => setPlan(undefined)}>
                Cancel
              </button>
              <button
                className="btn danger"
                disabled={
                  busy || confirmation !== actionConfirmation(plan, plan.queue.extensionNumber)
                }
                onClick={() =>
                  void act(async () => {
                    const run = await api<{ status: string }>({
                      action: "execute",
                      planId: plan.id,
                      confirmation,
                    });
                    setPlan(undefined);
                    setNotice(
                      `Agent action ${run.status}. Inspect Activity for each user’s result.`,
                    );
                  })
                }
              >
                {busy
                  ? "Running…"
                  : queueAction(plan) === "login_selected"
                    ? "Log selected agents in"
                    : "Log previewed agents out"}
              </button>
            </div>
          </section>
        </div>
      )}
      {memberDialog && q && (
        <div className="modal-backdrop">
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="member-title">
            <div className="panel-title">
              <h2 id="member-title">Manage membership</h2>
              <button
                className="icon-button"
                disabled={busy}
                aria-label="Close membership"
                onClick={() => setMemberDialog(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <p>
              {q.name} · Ext {q.extensionNumber}. Changes affect all assigned devices.
            </p>
            <label>
              Exact GoTo user key
              <input autoFocus value={userKey} onChange={(e) => setUserKey(e.target.value)} />
            </label>
            <div className="dialog-actions">
              {[false, true].map((login) => (
                <button
                  key={String(login)}
                  className={`btn ${login ? "primary" : "danger"}`}
                  disabled={busy || !userKey.trim()}
                  onClick={() =>
                    void act(async () => {
                      const result = await api<{ verified: boolean }>({
                        action: "member",
                        queueId: q.id,
                        userKey: userKey.trim(),
                        login,
                      });
                      setMemberDialog(false);
                      setNotice(
                        result.verified
                          ? `User ${login ? "login" : "logout"} verified.`
                          : "Roster did not confirm the requested state. Inspect before retrying.",
                      );
                    })
                  }
                >
                  Log user {login ? "in" : "out"}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function Stat({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: string;
  detail: string;
  icon: string;
}) {
  return (
    <section className="stat">
      <div className="stat-label">
        {label}
        <Icon name={icon} size={18} />
      </div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </section>
  );
}
function RunList({ runs }: { runs: Run[] }) {
  return (
    <div>
      {runs.map((r) => (
        <details className="run" key={r.id}>
          <summary>
            <span className="run-icon">
              <Icon name="logout" size={18} />
            </span>
            <div>
              <strong>{r.queueName}</strong>
              <small>{queueActionLabels[queueAction(r)]}</small>
              <small>
                {time(r.createdAt)} · {r.actor} · {r.mode}
              </small>
            </div>
            <span className="run-summary">
              {
                r.outcomes.filter((o) =>
                  ["verified_out", "already_out", "verified_in", "already_in"].includes(o.status),
                ).length
              }{" "}
              / {r.outcomes.length} confirmed
            </span>
            <Badge tone={r.status === "complete" ? "green" : "amber"}>{r.status}</Badge>
          </summary>
          <div className="run-detail">
            {r.outcomes.map((o) => (
              <p key={o.userKey}>
                <strong>
                  {o.name || o.userKey}
                  {o.name && <small className="block">{o.userKey}</small>}
                </strong>
                <Badge>{o.status.replaceAll("_", " ")}</Badge>
                <span>{o.detail}</span>
              </p>
            ))}
            {!r.outcomes.length && <p>No users in preview.</p>}
            <small>Run ID: {r.id}</small>
          </div>
        </details>
      ))}
    </div>
  );
}
