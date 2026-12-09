"use client";
import { useEffect, useState } from "react";
import type { Accounts } from "@/lib/account";
export function AccountsPanel({ canManage }: { canManage: boolean }) {
  const [d, setD] = useState<Accounts>(),
    [error, setError] = useState("");
  async function load() {
    const r = await fetch("/api/accounts");
    if (r.ok) setD(await r.json());
  }
  useEffect(() => {
    let active = true;
    void fetch("/api/accounts")
      .then((r) => (r.ok ? r.json() : undefined))
      .then((value) => {
        if (active && value) setD(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  async function act(b: unknown) {
    setError("");
    try {
      const r = await fetch("/api/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b),
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="panel import-panel">
      <h3>GoTo account discovery</h3>
      <p>
        The shared NTS GoTo connection is managed by the designated integration owner. Colleagues do
        not need to connect personal GoTo accounts. The account key is discovered from that
        authorized GoTo login. No account key is required in .env. If multiple accounts are
        available, choose one explicitly.
      </p>
      <button
        disabled={!canManage}
        className="btn secondary"
        onClick={() => void act({ action: "discover" })}
      >
        Discover accounts
      </button>
      {error && <p role="alert">{error}</p>}
      {d?.accounts.map((a) => (
        <button
          disabled={!canManage}
          key={a.key}
          className="btn secondary"
          onClick={() => void act({ key: a.key })}
        >
          {a.name}
          {d.selected === a.key ? " · Selected" : ""}
        </button>
      ))}
    </section>
  );
}
