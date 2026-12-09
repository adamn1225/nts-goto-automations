"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
export default function SetPassword() {
  const router = useRouter();
  const [token, setToken] = useState<{ hash: string; type: string }>(),
    [ready, setReady] = useState(false),
    [loaded, setLoaded] = useState(false),
    [verified, setVerified] = useState(false);
  const [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const hash = params.get("token_hash"),
        type = params.get("type");
      // Keep link secrets out of request URLs, browser history and referrers.
      window.history.replaceState(null, "", window.location.pathname);
      if (hash && type) setToken({ hash, type });
      void fetch("/api/invitations", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => setReady(d.ready))
        .catch(() => {})
        .finally(() => setLoaded(true));
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  async function send(payload: unknown) {
    const r = await fetch("/api/invitations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "Password setup failed.");
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      if (token && !verified) {
        await send({ action: "verify", tokenHash: token.hash, type: token.type, password });
        setVerified(true);
        setReady(true);
      }
      await send({ action: "password", password });
      setPassword("");
      setConfirmation("");
      router.replace("/");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not set your password.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        background: "#f3f6f8",
      }}
    >
      <section className="panel login" style={{ width: "100%", maxWidth: 500, margin: 0 }}>
        <span className="eyebrow">NTS / QUEUE OPERATIONS</span>
        <h1>Choose your password</h1>
        <p>
          Set a password of at least 12 characters. Your administrator does not need to know it.
        </p>
        {error && (
          <p className="message error" role="alert">
            {error}
          </p>
        )}
        {!loaded ? (
          <p>Opening your invitation…</p>
        ) : token || ready ? (
          <form onSubmit={submit}>
            <label>
              New password
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label>
              Confirm password
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
            <button className="btn primary" disabled={busy}>
              {busy ? "Saving…" : "Save password and sign in"}
            </button>
          </form>
        ) : (
          <p>
            Open the password link in your invitation email. If it has expired or was already used,
            ask an application administrator to send a new link.
          </p>
        )}
        <p style={{ marginTop: 20 }}>
          <Link href="/">Back to sign in</Link>
        </p>
      </section>
    </main>
  );
}
