# NTS Queue Operations

Local GoTo Connect operations app in `/home/bender/nts-queue-automations` (Ubuntu-22.04). Windows path: `\\wsl.localhost\Ubuntu-22.04\home\bender\nts-queue-automations`.

## Run inside WSL

Node **22.18 or later** is required for the built-in `node:sqlite` database. Node 22 currently prints an experimental SQLite warning.

```bash
cd /home/bender/nts-queue-automations
npm install
npm run dev
```

Open **http://localhost:3000**. The default workspace is **demo**: membership changes use a simulated queue 180 with Andrew and Julian as illustrative members. No existing project credentials were copied. The two initial schedules (weekdays at 17:00 and an optional 20:00) are disabled. You can add, remove, and edit times, days, and target queues; weekends are not selected by default. Ring strategy remains configured in GoTo.

## What works

- **Queue controls** adds explicit bulk agent login/logout, logout exceptions, named previews, queue extension diagnostics, queue metrics and agent-state history. Schedules support explicit actions and one-date or weekly recurrence. [Capabilities and API limits](docs/QUEUE-CONTROLS.md).

- Admin-issued email invitations let users choose their own passwords. Both NTS email domains resolve to the same existing identity. Enabled administrators receive aggregated queue/schedule change emails. See [email and login](docs/EMAIL-AND-LOGIN.md).

- **History** retrieves completed call summaries (`cr.v1.read`) and queue-caller visits (`queue-caller.v1.read` plus the relevant Contact Center entitlement). Last 24 hours/7 days or custom UTC-converted windows up to 31 days, queue filtering, and explicit pagination. Fetch times display in Eastern. Summary counts and queue-visit counts are kept separate.
- History can fetch and analyze individual inbound detailed reports, or up to ten displayed inbound reports, into **Pickup review**. This is an on-demand import, not continuous live event ingestion. Existing OAuth grants need reconnection after adding history scopes to the GoTo client. History never changes queue membership.
- **Answer speed by agent** (top of Pickup review) summarizes queue-visit ring times per agent (`queue-caller.v1.read`) and flags near-instant or unusually uniform answers. **Check** on an agent measures the exact ringing-to-connected milliseconds for their newest 10–50 answered calls from each call's detailed report (`cr.v1.read`), in batches of ten, without saving the reports. It is a review signal, not proof of auto answer.
- **Who wins when several phones ring at once** (below that table) opens 50–200 calls spread across the chosen range, reads every participant who rang from each detailed report, and compares each agent's wins in simultaneous-ring races with the wins chance alone would give them. It reuses `cr.v1.read`, works in batches of ten and saves nothing.

- **Users** lists account users including admins and users with no observed queue login. Search names, emails, extensions, and exact keys; incomplete account/role/roster coverage is explicit.
- **All available queues** shows the complete returned queue inventory with search, UUIDs, extensions, queue type, write status, and access to each roster.
- Searchable **Help & support** with a downloadable operator guide. Canonical content is in `lib/help.ts`, served by `/api/help`.
- Optional Supabase email/password sign-in, enabled operator records, administrator/viewer roles, and an RLS migration. Follow [new-project setup](docs/SUPABASE-SETUP.md). Production uses Supabase operational storage and a shared GoTo connection. See [Netlify operations](docs/NETLIFY-OPERATIONS.md).

- Paginated GoTo queue discovery and roster retrieval, queue login/logout, and post-request membership verification.
- A manual reset previews a roster, expires after two minutes, requires `RESET <extension>`, and can execute only once. New arrivals outside that snapshot are not removed.
- Persistent Supabase operational storage on Netlify, with SQLite retained for local development. Schedules, per-user outcomes, audit records, atomic queue locks and occurrence claims survive function restarts.
- A separate worker executes due schedules without a browser. Matching queue/time/date occurrences are deduplicated across schedules and worker processes. Rejoining brokers remain logged in until a later configured reset.
- Server-side OAuth authorization-code flow, encrypted token storage, refresh serialization, signed admin sessions, same-origin mutation checks, and a queue ID allowlist for live writes.
- Completed call report import and optional API retrieval, participant ringing-to-connected observations, explicit incomplete-data notes, and JSON export. **This is not an auto-answer detector or a misconduct finding.**
- Read-only device inventory and find-me/follow-me inspection by extension resource ID.

## Connect the test queue

For Supabase sign-in, `GOTO_INTEGRATION_OWNER_IDS` must contain the designated owner’s Auth UUID. Only that enabled administrator can connect or replace the shared GoTo authorization; colleagues use the shared grant. New grants are validated before replacing saved tokens.

1. Copy `.env.example` to `.env.local` and keep its permissions private (`chmod 600 .env.local`). Set `GOTO_MODE=live`, the OAuth client ID/secret, and `STORAGE_BACKEND=sqlite` for local development. The account key is discovered after authorization; `GOTO_ACCOUNT_KEY` is an optional numeric-string override. Keep writes and the worker disabled initially.
2. Set a unique `ADMIN_PASSWORD` of at least 16 characters, a random `SESSION_SECRET` of at least 32 characters, and a `TOKEN_ENCRYPTION_KEY` containing 32 random bytes as 64 hex characters. Generate independent values locally with `node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'`; never commit or paste secrets into a shared chat.
3. Register the exact callback `${APP_URL}/api/oauth/callback` in GoTo. Default local address: `http://localhost:3000/api/oauth/callback`. If your GoTo client requires HTTPS, use an approved HTTPS host and set `APP_URL` to that exact origin. Visit the matching app URL; same-origin checks intentionally reject other origins.
4. Restart the app, sign in, and use **Connection → Connect GoTo administrator**. Queue operations require an admin/super admin with `voice-admin.v1.read` and `voice-admin.v1.write`. Scope grants do not create admin privileges. Optional report retrieval requires `cr.v1.read`; append it to `GOTO_SCOPES` and reconnect when needed.
5. Discover GoTo TEST QUEUE **extension 180**, then verify its real queue UUID with the team. Extension 180 is **not** the queue ID. Put only that UUID in `GOTO_ALLOWED_QUEUE_IDS`, set `GOTO_ENABLE_WRITES=true`, and restart. The code does not infer a production queue from an extension number. Day to day, administrators choose which queues the app may change on the **Queues** screen (Allow/Block per queue, or search and allow/block everything shown); this is stored in the app database and audited, so added or deleted GoTo queues need no env change. `GOTO_ALLOWED_QUEUE_IDS` remains an optional fixed list (and `*` allows every queue).
6. Follow [the test and rollout checklist](docs/ROLLOUT.md), including app/desk phone behavior and an active call. No real GoTo request was verified during initial development because credentials were not supplied.

The app is bound to loopback by default and uses a shared administrator password for the local pilot. Before a team deployment, put it behind approved HTTPS/SSO, adopt individual operator identity, and define access, backup, retention, and alert ownership. Do not expose the dev server publicly.

For individual operator accounts, follow [Supabase setup](docs/SUPABASE-SETUP.md) and select `AUTH_PROVIDER=supabase`. Application operators and GoTo brokers are distinct lists.

For the user directory, grant **`identity:`** and **`users.v1.lines.read`** in the GoTo client and `GOTO_SCOPES`, then reconnect. The Admin API supplies account names/roles with offset pagination; the Connect Users API supplies line mappings with marker pagination. If Admin access fails, the app can fall back to Connect users with admin status unknown and full account coverage unconfirmed. Queue rosters establish current login, not permanent eligibility.

## Run schedules

On Netlify, use the scheduled/background functions described in [Netlify operations](docs/NETLIFY-OPERATIONS.md). The following terminal worker is for an always-on local host; do not run it against production alongside the Netlify scheduler.

Save and enable a schedule in the UI. Set `QUEUE_WORKER_ENABLED=true` in `.env.local`, then run a separate WSL terminal:

```bash
cd /home/bender/nts-queue-automations
npm run worker
```

The worker reloads saved schedules every ten seconds; environment changes need a restart. All schedules use `America/New_York`, including daylight saving. Each distinct queue/time/local-date can run once. A repeated fall-back hour is deduplicated; a nonexistent spring-forward time is skipped. Missed minutes are **not** replayed after downtime. A slow discovery that passes its scheduled minute is skipped rather than causing an unexpected late logout. Failure of one occurrence does not trigger repeated logouts.

The worker must remain running. Windows sleep, WSL shutdown, and a stopped terminal can stop it. [deploy/nts-queue-worker.service](deploy/nts-queue-worker.service) is an uninstalled template: replace its Node executable path before use. No system service or live schedule was enabled by this implementation. Use an always-on deployment for dependable business operation and external health alerts; a browser heartbeat alone is not an alerting service.

The reset snapshots the roster at its due time and issues logouts serially. Writes are not automatically retried, including lost responses and rate limits, because a broker could have rejoined. Read requests honor short `Retry-After` delays with bounded retries. “Verified out” means absent from the immediate post-request roster, not permanently blocked. A run has an eight-minute work deadline and a ten-minute queue lock. Interrupted/uncertain results require review before a new preview. For a very large roster, measure completion latency on the test queue before rollout.

## Storage and checks

`data/queue-ops.sqlite` and its WAL files are local durable state, ignored by Git. OAuth tokens are encrypted using the configured key. Loss of that key requires reconnecting GoTo. Back up the database securely using SQLite's backup facility; do not copy a live main database without its WAL. Runtime data is partitioned by mode and account. This paragraph applies to `STORAGE_BACKEND=sqlite` only. Netlify requires `STORAGE_BACKEND=supabase`; see [cloud deployment, migration, owner access and scheduling](docs/NETLIFY-OPERATIONS.md).

```bash
npm test
npx tsc --noEmit
npm run build
```

Tests cover Eastern time/DST, arbitrary schedules, event completeness, token tampering, live write guards, immutable reset snapshots, lost responses, rejoining users, queue locks, replay rejection, and two real worker processes sharing a due occurrence.

See [API notes and auto-answer investigation](docs/API-NOTES.md) for verified paths, documentation discrepancies, evidence limitations, and next integration steps. Automatic live event ingestion, subscription renewal, historical bulk sync, presence, aggregate broker scoring, device provisioning changes, and Slack/outage alerts are not implemented. SendGrid invitations and queue/schedule summaries are available as described above.
