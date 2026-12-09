# Queue controls and explicit scheduled actions

## What the schedule does

The original reset schedule logs out agents currently present in each selected queue once at its due time. It does not toggle a queue, turn incoming calls off, change round robin/blast ring, or stop an agent from rejoining. A disabled schedule does nothing. A queue with no logged-in agents still follows GoTo's configured no-agent and fallback routing.

The schedule editor now separates its enabled switch from the action to perform:

| Action | Exact behavior |
| --- | --- |
| Log out all currently logged-in agents | Snapshot the current roster, subtract explicit exceptions, then log out those previewed agents who are still in. New arrivals are excluded. |
| Log out selected agents | Snapshot the selected agents who are currently in the queue. Only that snapshot can be logged out. |
| Log in selected agents | Request login for the exact selected user keys. Agents already logged in are skipped. No automatic enrollment of all account users or admins occurs. |

Select target queues, Eastern time, weekdays or a single calendar date. One-date schedules use the calendar date's weekday and cannot be enabled for a date/time already past when saved. All schedules follow America/New_York daylight saving. Nonexistent spring-forward times are missed, and equivalent fall-back occurrences are deduplicated. Once a one-date rule is past, it will not run again; disable/remove it to tidy the list.

The editor provides searchable, bounded-height queue and agent lists, optional logout exceptions, and a plain-language summary before saving. Its switch says **Schedule on/off**, and explains that it controls this automation only. Saving does not start the worker or immediately run an action.

### Before a live schedule can run

The schedule page reports these prerequisites separately: `QUEUE_WORKER_ENABLED=true`, `GOTO_ENABLE_WRITES=true`, the selected GoTo account, and each target queue being allowed for app changes. The rule itself must also be saved ON, and the worker must have a recent heartbeat. Saving a rule OFF only stores its settings; it will never create a scheduled job. The save button explicitly distinguishes saving ON from saving OFF.

Check the environment serving the app. `.env.local` configures local development; it does not change Netlify. `.env.example` is a template. Production function variables are configured in Netlify, and changes take effect after redeployment. Check the deployed app's readiness panel and Activity when testing a Netlify schedule. A localhost process may use a different database and different flags.

For a controlled test, choose **Log out selected agents**, select only the intended user, select only the intended queue, and choose a future one-time date/time. A rule configured as logout-all can affect every logged-in agent in its target queues. Missed 5 PM rules are not replayed later merely because flags are enabled afterward.

Existing saved rules without an action remain **logout-all**. Existing plans, history and job records remain readable. The local worker and Netlify background worker both support the new actions. Netlify jobs record a settings fingerprint: editing a dispatched schedule causes the old pending job to be skipped, rather than executing a newly substituted action. Running actions are not cancelled by later edits. Equivalent same-minute rules deduplicate; conflicting login/logout targets for the same queue/time/day are rejected on save. Use different minutes for different intended actions.

## Manual controls

Open **Queue controls**, choose a queue, select the explicit agent action, and preview changes. The preview shows target names/keys and requires **LOG IN <extension>** or **LOG OUT <extension>**. It expires after two minutes. No toggle operation exists. The original one-time roster logout remains accessible from Queues.

The existing administrator role, selected-account checks, live-write flag, queue allowlist, per-queue lock, immutable target snapshot and single-use plan still apply. A request is not automatically repeated after an uncertain response: an agent may have rejoined or left. Activity reports verified/already-in or verified/already-out results according to the requested action. It retains names for new outcomes when known, plus exact user keys for troubleshooting.

Login/logout device behavior remains subject to GoTo. Test app and desk phone behavior on extension 180 before production use; a successful API response and follow-up roster do not prove how a particular phone handles an active call.

## Published GoTo capabilities checked December 9, 2026

The current GoTo Connect OpenAPI document contains these four dedicated queue operations:

| Operation | Implemented use |
| --- | --- |
| `GET /voice-admin/v1/call-queues` | Paginated queue inventory, name, extension, UUID and BASIC/ICR type |
| `GET /voice-admin/v1/call-queues/{callQueueId}/users` | Current logged-in roster |
| `POST /voice-admin/v1/call-queues/{callQueueId}/users` | Explicit agent login |
| `DELETE /voice-admin/v1/call-queues/{callQueueId}/users/{userKey}` | Explicit agent logout |

The extension inventory can list `CALL_QUEUE` resources and expose directory/auto-attendant visibility and other metadata. The generic extension creation and PATCH descriptions explicitly restrict those operations to **direct extensions/lines**. They are not used to create, rename, renumber, or configure queues. No queue creation/deletion action is offered through a guessed endpoint or an ambiguous generic delete.

Queue on/off, ring strategy, hold music, announcements, queue limits/timeouts, fallback routing, recording configuration, wrap-up settings, permanent agent assignments, pause controls, skills and priorities remain managed in GoTo Admin. The app's capability catalog lists those limits visibly. The deprecated `/v2/session` real-time API is not a queue configuration API and is not started by these tools.

## Read-only diagnostics and analytics

Queue controls shows queue metadata and a fresh named roster. It also reads matching queue extension metadata, showing only fields returned by GoTo, with an optional raw JSON view.

The analytics section supports custom windows up to 31 days, last hour/day/week, provider pagination and these views:

- Historical queue metrics: 15-minute totals for calls, handled/abandoned calls, talk/hold/wrap-up/wait seconds, service level and all returned additional fields. Metrics are fetched for the account and filtered to the selected queue. A page containing only other queues can still have a next page.
- Queue caller visits: the existing queue-caller history, filtered to the selected queue.
- Historical agent states: login/logout, available, working and paused observations, optionally filtered by agent IDs. States are read-only; duration is provider-reported seconds.

Metrics/caller visits require `queue-caller.v1.read` and the appropriate Contact Center entitlement. Agent states additionally require `cc-analytics.v1.agent-status.read`, enabled on the OAuth client and granted by reconnecting as the integration owner. The new scope is not silently added to an existing grant. Provider/license/scope failures are shown as errors, not zero activity. Recent/ongoing data can take up to seven hours to become available. Timing remains a review signal, not evidence of auto-answer automation.

## Verified provider discrepancies

- On the live test account, extension listing succeeds for the test queue, while GET of its listed extension ID returns 404. The app retains listed metadata and displays the detailed-lookup failure.
- The live metrics endpoint returns `queueMetricsPeriods`; the published response schema calls it `items`. Both verified/documented envelopes are supported. Unknown shapes fail clearly.
- The test queue's last-day metrics query succeeded with no matching active periods. This is not a claim that the account has no call history.
- At implementation time the shared grant included queue metrics scope but not historical agent-state scope. Agent-state access requires the owner to enable/grant that scope.

No live membership changes, ring-strategy changes or schedule activation were performed while implementing/verifying these controls. Local browser checks use an isolated demo SQLite directory and a disabled worker.

Sources: [GoTo queue API](https://developer.goto.com/GoToConnect/#tag/Call-Queues), [extension API](https://developer.goto.com/GoToConnect/#tag/Extension), [analytics overview](https://developer.goto.com/GoToConnect/#tag/Contact-Center-Analytics-Overview). The current machine-readable specification is embedded in the official [GoTo Connect page data](https://developer.goto.com/page-data/GoToConnect/page-data.json).
