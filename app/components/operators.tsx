"use client";
import { useEffect, useState } from "react";
import type { OperatorRecord } from "@/lib/supabase";

async function send(url: string, payload: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Request failed.");
  return data;
}

export function AccountSettings({ email }: { email: string }) {
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [msg, setMsg] = useState(""), [err, setErr] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setMsg(""); setErr("");
    try { await send("/api/account", { current, next }); setMsg("Password changed."); setCurrent(""); setNext(""); }
    catch (x) { setErr((x as Error).message); }
  }
  return <section className="panel"><div className="panel-title"><div><span className="eyebrow">YOUR ACCOUNT</span><h2>Change password</h2></div></div>
    <form className="padded" onSubmit={submit} style={{ display: "grid", gap: 12, maxWidth: 420 }}>
      <p className="muted">Signed in as {email}. Use at least 12 characters.</p>
      <label>Current password<input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} required /></label>
      <label>New password<input type="password" autoComplete="new-password" minLength={12} value={next} onChange={e => setNext(e.target.value)} required /></label>
      <button className="btn primary" type="submit">Change password</button>
      {msg && <p>{msg}</p>}{err && <p className="error">{err}</p>}
    </form></section>;
}

export function OperatorAdmin({ meId }: { meId: string }) {
  const [rows, setRows] = useState<(OperatorRecord&{protected?:boolean})[]>([]), [err, setErr] = useState(""), [msg, setMsg] = useState("");
  const [f, setF] = useState({ email: "", name: "", role: "viewer", password: "" });
  async function load() {
    const r = await fetch("/api/operators", { cache: "no-store" }), d = await r.json();
    if (!r.ok) setErr(d.error || "Could not load accounts."); else setRows(d.operators);
  }
  useEffect(() => { const timer=setTimeout(() => void load(),0); return () => clearTimeout(timer); }, []);
  async function run(payload: unknown, ok: string) {
    setErr(""); setMsg("");
    try { await send("/api/operators", payload); setMsg(ok); await load(); } catch (x) { setErr((x as Error).message); }
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    await run({ action: "create", ...f }, `Created ${f.email}. Share the password securely; they can change it under Account.`);
    setF({ email: "", name: "", role: "viewer", password: "" });
  }
  return <section className="panel"><div className="panel-title"><div><span className="eyebrow">ADMINISTRATION</span><h2>Operator accounts</h2></div></div>
    {err && <p className="padded error">{err}</p>}{msg && <p className="padded">{msg}</p>}
    <div className="table-scroll"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      {rows.map(o => <tr key={o.id}><td><strong>{o.name || "—"}</strong></td><td>{o.email}</td>
        <td><select value={o.role} disabled={o.id === meId||o.protected} onChange={e => void run({ action: "update", userId: o.id, role: e.target.value }, "Role updated.")}><option value="administrator">Administrator</option><option value="viewer">Viewer</option></select></td>
        <td><span className={`badge ${o.enabled ? "green" : "neutral"}`}>{o.enabled ? "Enabled" : "Disabled"}</span></td>
        <td>{o.id !== meId && !o.protected && <button className="text-button" onClick={() => void run({ action: "update", userId: o.id, enabled: !o.enabled }, o.enabled ? "Account disabled." : "Account enabled.")}>{o.enabled ? "Disable" : "Enable"}</button>}{" "}
          <button disabled={o.protected} title={o.protected?"Managed by the integration owner":undefined} className="text-button" onClick={() => { const p = window.prompt(`New password for ${o.email} (12+ characters):`); if (p) void run({ action: "reset-password", userId: o.id, password: p }, "Password reset."); }}>Reset password</button></td></tr>)}
    </tbody></table></div>
    <form className="padded" onSubmit={create} style={{ display: "grid", gap: 12, maxWidth: 460 }}>
      <h3>Add an account</h3>
      <label>Name<input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} required /></label>
      <label>Email<input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} required /></label>
      <label>Role<select value={f.role} onChange={e => setF({ ...f, role: e.target.value })}><option value="viewer">Viewer (read-only)</option><option value="administrator">Administrator</option></select></label>
      <label>Temporary password (12+ characters)<input type="password" autoComplete="new-password" minLength={12} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} required /></label>
      <button className="btn primary" type="submit">Create account</button>
    </form></section>;
}
