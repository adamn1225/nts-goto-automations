# New Supabase project setup

Production uses Supabase Auth and operational storage. The existing project is `nts-goto-automations`. Apply both migrations when setting up another environment. See [Netlify operations](NETLIFY-OPERATIONS.md) for the shared GoTo connection, migration and cloud scheduler.

## What goes where

| Data | Location in this version |
| --- | --- |
| Application email/password accounts | Supabase Auth, after setup |
| Operator access and administrator/viewer role | Supabase Postgres `public.app_operators` |
| GoTo users, admin-role evidence, extensions, queues, current queue logins | Read from GoTo APIs on demand |
| Schedules, encrypted GoTo OAuth tokens, reset history, audit, worker locks and occurrence claims | Server-only Supabase operational tables on Netlify; SQLite for local development |

The operational migration adds atomic leases, occurrence claims and job enqueueing. Operational tables/RPCs are inaccessible to public/browser credentials. Only server code uses the Supabase secret key.

## Provision and grant access

1. Create a Supabase project (this deployment uses `nts-goto-automations`) in the organization's approved region and billing plan. Store its database password in the approved password manager.
2. In Authentication settings, enable email/password authentication and **disable public signups**. Configure the approved site URL and session policy. This app provides admin-issued invitation/password setup pages; public signup and public self-service recovery are not provided. See [email and login setup](EMAIL-AND-LOGIN.md).
3. Run `supabase/migrations/202612080001_operator_access.sql` once using the authorized SQL Editor or the team's authenticated migration workflow. It enables row-level security and permits authenticated users to read only their own enabled operator record. No client insert/update/delete policies exist, so an operator cannot self-promote.
4. Create and confirm the first approved email/password account through the team's authorized Supabase user-management procedure. For a pilot, use the dashboard's Create User flow and the organization's secure password delivery/rotation process. Do not assume Supabase invite/recovery links are handled by this app.
5. Copy that Auth user's UUID, then grant access in the authorized SQL Editor. Replace the placeholders before running:

```sql
insert into public.app_operators (user_id, display_name, role, enabled)
values ('REPLACE_WITH_AUTH_USER_UUID', 'Operator name', 'administrator', true);
```

Use `viewer` for read-only dashboards, directory, and help access. Mutations, schedule changes, report imports, administrator support actions, require `administrator`; GoTo connection management additionally requires the designated integration owner. These application roles do not alter GoTo roles or a broker's queue eligibility.

## Configure the server

Use `.env.local` with restricted permissions. The publishable key covers sign-in and password changes. The **Operators** page (administrators only) creates accounts, changes roles, disables accounts and sends password links, which requires a server-only secret key: set `SUPABASE_SECRET_KEY` (Project Settings > API Keys > secret key) in `.env.local` and in Netlify as a secret variable. It is used only in server code and never sent to the browser; this server key is also required for cloud operational storage and resolving either NTS email domain at sign-in. Create the first administrator as described above; after that, further accounts can be invited from the Operators page without an administrator choosing their passwords.

```dotenv
AUTH_PROVIDER=supabase
SUPABASE_URL=https://YOUR_PROJECT_REFERENCE.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_PROJECT_PUBLISHABLE_KEY
APP_URL=http://localhost:3000
TOKEN_ENCRYPTION_KEY=YOUR_64_HEX_CHARACTER_KEY
SESSION_SECRET=YOUR_RANDOM_SECRET_OF_AT_LEAST_32_CHARACTERS
```

Keep an existing token encryption key if GoTo is already connected; changing it makes stored credentials unreadable. Use HTTPS and the exact `APP_URL` origin for a team deployment. Supabase requests require HTTPS except for a loopback development instance. Restart after environment changes. You may leave `GOTO_MODE=demo` while testing Supabase sign-in against simulated GoTo data.

The sign-in screen switches to email/password. Every protected request validates the access token through Supabase's user endpoint and reads the enabled operator row through RLS. The token is encrypted in an HttpOnly, SameSite cookie. Sessions last at most one hour and require sign-in again; silent refresh and self-service recovery are not implemented. The shared local administrator-password path is not accepted while `AUTH_PROVIDER=supabase` is selected.

## Verify against the new project

- An enabled administrator can sign in and sees the correct operator identity.
- A valid Auth user without an enabled operator row cannot enter the app.
- A viewer can read the directory/help but cannot mutate data or authorize GoTo, including direct API calls.
- Setting `enabled=false` blocks the next protected request even while its access token remains valid.
- Authenticated clients cannot insert/update/delete operator rows or promote themselves. Never supply an administrative database key to browser code.
- Logout clears the app cookie; expiry requires sign-in again. Verify outage handling and the organization's account-recovery procedure.

Automated tests mock the Supabase HTTP boundary and verify user lookup, enabled access, viewer restrictions, and revoked access. Hosted operational checks verify atomic locks, job deduplication and public access denial. Verify actual sign-in and operator access for each environment.

References: [password authentication](https://supabase.com/docs/guides/auth/passwords), [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security), [API keys](https://supabase.com/docs/guides/api/api-keys).

## Deploy migrations and generate types with the Supabase CLI

`supabase/config.toml` holds the CLI configuration; migrations live in `supabase/migrations/`. Authenticate once with `supabase login` (or set `SUPABASE_ACCESS_TOKEN`), then link the project (the reference is in Project Settings > General; you are asked for the database password):

```bash
npm run db:link -- YOUR_PROJECT_REF
npm run db:status        # local vs. remote migration history
npm run db:push:dry      # preview pending migrations
npm run db:push          # apply them to the linked project
npm run db:types         # regenerate lib/database.types.ts from the linked project
```

Create a new migration with `npm run db:new -- add_something`, edit the generated SQL file, preview with `db:push:dry`, apply with `db:push`, then run `db:types` and commit the result. `npm run db:types:local` generates from a local Supabase stack (`supabase start`, requires Docker). A failed generation leaves the existing types file untouched.

Netlify does not run migrations: apply them from a trusted machine or CI before deploying. Netlify needs only the runtime variables (`AUTH_PROVIDER`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, etc.), never the CLI access token or database password. Set `STORAGE_BACKEND=supabase` on Netlify and apply `202612090001_operational_storage.sql` before deploying the cloud-compatible code.

Apply `202612090002_operator_invitations.sql` for invitation/password setup tracking. See [Email and login](EMAIL-AND-LOGIN.md) for SendGrid, domain aliases and delivery verification.
