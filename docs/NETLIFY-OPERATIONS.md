# Netlify operations and the shared GoTo connection

Application accounts use Supabase email/password authentication. They do not need GoTo admin permissions. All authorized operators use one server-side GoTo grant, subject to their application administrator/viewer role. Only the enabled administrator for **noah@ntslogistics.com** may connect, replace, discover, or select the shared GoTo account. Other app administrators cannot reset the owner’s password, disable that account or change its role through Operators. This is enforced by Auth UUID in `GOTO_INTEGRATION_OWNER_IDS`, not by an email supplied by the browser.

## Production storage

Set `STORAGE_BACKEND=supabase`. Netlify refuses SQLite storage because its function filesystem is ephemeral. `ops_records` holds schedules, allowed queues, encrypted GoTo tokens, selected account, plans, jobs and runs. `ops_audit` stores new audit events; imported audit records remain visible through the legacy audit bucket. `ops_leases` and `ops_occurrences` coordinate concurrent invocations. All operational tables and RPCs are server-only; public and authenticated browser clients have no access. GoTo remains the source for users, devices, queues and call reports.

Keep `TOKEN_ENCRYPTION_KEY` stable. Losing or replacing it requires reconnecting GoTo. Back up Supabase using the organization's backup policy. SQLite remains available for isolated local development (`STORAGE_BACKEND=sqlite`). A local process configured for production Supabase can affect production data; use a separate demo project when testing.

## Apply or repeat the migration

Run in WSL from this repository. `.env.production` supplies the destination; `.env`/`.env.local` supplies the source SQLite directory and source encryption key. These files are private and ignored by Git.

```bash
npm run db:push:dry
npm run db:push
INTEGRATION_OWNER_EMAIL=noah@ntslogistics.com npm run storage:migrate:dry
INTEGRATION_OWNER_EMAIL=noah@ntslogistics.com npm run storage:migrate
npm run storage:verify
```

The import skips existing destination rows, re-encrypts matching-client OAuth tokens with the production key, and imports schedules disabled. It does not copy old reset previews, send GoTo membership changes, or create operator accounts. Owner resolution verifies an existing enabled application administrator and writes its UUID to the private production environment file. The storage verifier creates and removes isolated test rows, checks concurrent locks/job deduplication and public access denial, and never contacts GoTo.

## Production environment

Use the existing GoTo client, scopes, exact HTTPS `APP_URL`, Supabase URL/publishable key, server-only Supabase secret, `SESSION_SECRET`, and token encryption key. Add:

```dotenv
AUTH_PROVIDER=supabase
STORAGE_BACKEND=supabase
DEPLOYMENT_CONTEXT=production
GOTO_MODE=live
GOTO_INTEGRATION_OWNER_IDS=THE_VERIFIED_SUPABASE_AUTH_UUID
SCHEDULER_SECRET=A_RANDOM_SECRET_OF_AT_LEAST_32_CHARACTERS
QUEUE_WORKER_ENABLED=false
```

Set `DEPLOYMENT_CONTEXT=production` as a production-context Netlify environment variable with Functions scope. Netlify’s built-in `CONTEXT` is a build variable and cannot be used to authorize runtime jobs.

The numeric account key can be discovered from the shared GoTo grant; `GOTO_ACCOUNT_KEY` is an optional override. Live membership changes still require `GOTO_ENABLE_WRITES=true` and allowed queue UUIDs. Keep existing credentials server-side, and restrict production environment variables to the production deployment context. Live operations fail closed in deploy previews. Use demo mode and a separate DB/OAuth client for previews; do not share production credentials with preview builds.

## Cloud scheduling and manual resets

`queue-tick` runs each minute on the published production deploy. It calculates due times in `America/New_York`, including daylight saving, and atomically claims each queue/time/local-date. It dispatches `queue-run-background`, authenticated by the scheduler secret. Reset jobs have a 90-second dispatch window; stale jobs are marked missed, rather than replayed hours later. Long resets run in the background, within Netlify's 15-minute limit. The reset's own work deadline is eight minutes, with a ten-minute queue lock.

Manual resets keep the preview and typed confirmation. Netlify returns a queued acknowledgement; use Activity for background job status and per-user outcomes. The dashboard refreshes every 30 seconds. Manual jobs can run with automatic schedules disabled. Job state becomes running before any logout; platform retries cannot repeat a running or completed job. Uncertain outcomes require checking the current roster before making a new preview. Interrupted running jobs are not automatically replayed.

Automatic schedules remain disabled for rollout. To enable them after a controlled test: set `QUEUE_WORKER_ENABLED=true` in Netlify production, redeploy, then save/enable only the desired schedules. The heartbeat allows 150 seconds between cloud ticks. Closing the browser or shutting down WSL does not stop cloud scheduling. Do not run the local worker against the same production database at the same time.

## Deployment and recovery

Apply SQL before deploying code. Run `npm test`, `npx tsc --noEmit`, `npm run build`, and `npm run storage:verify`. After deployment, run `npm run deploy:verify` to exercise the deployed background function with a deliberately invalid job that cannot send GoTo requests. Deploy this repository with Netlify CLI or its existing Git integration. Environment changes require a new deployment. Verify sign-in, the owner-only connection control, shared users/queues, Activity and function deployment status. A real logout/device test must be coordinated separately with the test queue.

To stop automatic resets, disable affected schedules or set the worker flag false and redeploy. Disable live writes as an additional stop. Review any running job before retrying; disabling a schedule does not cancel a logout already sent. Do not roll back to the old SQLite production build: it cannot use this durable cloud state. Restore the cloud-compatible build or repair its configuration. An older deploy may retain different environment values, so verify the active deploy after any rollback.

If a grant expires or loses privileges, only the owner reconnects through Connection. Replacement authorization is tested against GoTo account discovery and queue reads before saved tokens are replaced. Application roles never grant GoTo permissions. Review the audit trail for changes; no Slack/email outage alerts are configured.

References: [Netlify background functions](https://docs.netlify.com/build/functions/background-functions/), [scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/), [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Email invitations and alias sign-in

Apply the invitation tracking migration and configure SendGrid server variables for production before the next deployment. [Email and login](EMAIL-AND-LOGIN.md) covers user-chosen passwords, either NTS domain at sign-in and administrator summaries.
