"use client";
import { useState } from "react";
import { helpArticles } from "@/lib/help";
export function HelpCenter() {
  const [search, setSearch] = useState("");
  const articles = helpArticles.filter((a) =>
    [a.category, a.title, ...a.paragraphs, ...(a.steps || [])]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <section className="panel help-intro">
        <div>
          <span className="eyebrow">NTS OPERATORS</span>
          <h2>Find your footing, then take control.</h2>
          <p>
            Learn the daily workflow, understand the evidence, and know what to collect when
            something needs attention.
          </p>
        </div>
        <a className="btn secondary" href="/api/help">
          Download user guide
        </a>
      </section>
      <div className="help-search">
        <label>
          Search help
          <input
            type="search"
            placeholder="Try: missing users, weekend, uncertain, sign in…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <span>{articles.length} articles</span>
      </div>
      <div className="help-grid">
        {articles.map((a) => (
          <details className="panel help-article" key={a.id} open={a.id === "start" && !search}>
            <summary>
              <span className="eyebrow">{a.category}</span>
              <h3>{a.title}</h3>
            </summary>
            <div>
              {a.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {a.steps && (
                <ol>
                  {a.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              )}
            </div>
          </details>
        ))}
      </div>
      {!articles.length && (
        <div className="empty">
          <h3>No matching articles</h3>
          <p>Try a shorter search or check with your application administrator.</p>
        </div>
      )}
      <section className="panel guidance">
        <h3>Need an administrator?</h3>
        <p>
          Share the affected queue/user identifiers, run ID, time, and exact error. Your team’s
          internal support contact has not been configured in this app. Keep passwords and tokens
          out of the ticket.
        </p>
      </section>
    </>
  );
}
