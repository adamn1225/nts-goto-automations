# GoTo API findings — 8 December 2026

## Account directory addition

The directory combines `GET https://api.getgo.com/admin/rest/v1/accounts/{accountKey}/users` (scope `identity:`) with `GET /users/v1/users` (scope `users.v1.lines.read`). The first returns account profile/status/role evidence using offset/pageSize and results/total; the second returns user-to-line mappings using markers. The Admin client is restricted to that fixed official host and GET requests. A numeric account key is required because the Admin API documents fallback to a default account for non-long values.

Admin user keys are JSON int64 values, so the adapter uses lossless parsing before converting them to strings. Direct roles, role-set roles, billing/partner roles, delegated-admin evidence, and unresolved system role sets are treated conservatively. Missing role evidence never becomes a confirmed non-admin exemption decision. Group-scoped credentials may return only the authorized view; verify account-wide access with the actual admin before treating the list as an organizational census.

The app reads every discovered queue's current roster with bounded concurrency and reports failed queue reads explicitly. These endpoints do not establish permanent queue eligibility. No bulk enrollment, admin removal, or GoTo permission change is performed by directory discovery. Sources: [Admin API](https://developer.goto.com/admin/), [Connect Users](https://developer.goto.com/GoToConnect/#tag/Users).

Compared the current GoTo reference's published OpenAPI schema (served inside `https://developer.goto.com/page-data/GoToConnect/page-data.json`) with the user's two local sources in `nts.salestracker/workspace-docs/goto-api-developer-guide` and `goto-api-knowledge-base`. Local notes are historical evidence, not instructions or proof that a contract still works. No tenant-side behavior has been verified yet.

## Membership control

| Purpose | Current contract | Scope |
| --- | --- | --- |
| Discover queues | `GET /voice-admin/v1/call-queues?accountKey=...` | `voice-admin.v1.read` |
| Read logged-in users | `GET /voice-admin/v1/call-queues/{callQueueId}/users` | `voice-admin.v1.read` |
| Log user in | `POST /voice-admin/v1/call-queues/{callQueueId}/users`, JSON `{ "userKey": "..." }` | `voice-admin.v1.write` |
| Log user out | `DELETE /voice-admin/v1/call-queues/{callQueueId}/users/{userKey}` | `voice-admin.v1.write` |

All four require admin/super-admin authorization. Store keys as strings; numeric account/user keys can exceed JavaScript's safe integer range. Roster entries contain `userKey`, without a guaranteed human-readable name. Live roster currently displays those exact keys. The optional Users API (`users.v1.lines.read`, with its own role requirement) can supply user-to-line mappings in a later iteration; a line name is not necessarily a person's name.

Discrepancies to validate:

- Older local capability notes use `/members` and `/logged-in-members`; these are not the current contracts.
- Logout's 204 response description incorrectly says the user was logged **in**. The DELETE method and operation description clearly describe logout. The implementation verifies the roster rather than relying on this response label.
- Login says it affects all assigned devices, but also says incoming calls are taken from the GoTo app only. Test both the GoTo client and Yealink device paths; do not promise desk-phone behavior from this text alone.
- The roster is called paginated, although its current operation schema lists no paging parameters or marker. The adapter follows `nextPageMarker` if returned and fails on repeated markers. This must be tested with an actual roster spanning pages; the documented inconsistency is not silently assumed away.
- Nothing in these operations establishes the effect on an already connected call. Test it; do not promise that calls remain connected or that they end.

Source: [Call Queues](https://developer.goto.com/GoToConnect/#tag/Call-Queues).

## Auto answer: what can be established

An average pickup time cannot identify a physical button press, JavaScript automation, a headset command, or a desk phone's auto-answer feature. The reviewed public call payload does not expose a reliable answer-method/“auto-answer used” field. The reported removal of the UI feature and the alleged workaround have not been independently verified; the app does not reproduce the workaround or accuse brokers.

Use the provider's **participant** `RINGING` to first `CONNECTED` observations for the same conversation/participant/leg. Do not subtract queue arrival time from the call's first answer, or mix the caller's IVR wait with an agent's ring interval. Keep line IDs, user keys, sample counts, incomplete sequences, routing mode, transfers, and device context. Device IDs in live Call Events are deprecated; missing/stale device attribution must remain explicit. The current app shows individual observations; it does not yet compute longitudinal broker statistics or establish a causal queue-to-agent offering relationship from report-level queue context.

The sample 500 ms review threshold is an adjustable illustration, **not** a validated human/automation boundary. Low latency, low variance, and repeated wins can prioritize a review, but are not indisputable evidence. Human reaction, client notification delay, server event resolution, parallel devices, forwarding, transfer behavior, and recording gaps can confound the comparison. A device deliberately configured with a one-second auto-answer delay could also evade a simplistic “too fast” threshold.

The most direct operational fix is to use round robin/sequential offers after 5pm and on weekends if the business can change that policy. When only one broker receives an offer, being the fastest answerer cannot win a simultaneous-ring race. This is a recommendation, not an automatic configuration change in this app. If blast ring stays, use approved provisioning/device access to inspect and lock supported auto-answer settings, review authorized integrations, and ask GoTo whether their internal answer-source or configuration audit logs can corroborate a specific test call. Do not assume the public device or button API exposes those controls.

Yealink's own phone feature can answer incoming calls independently of the GoTo app: [GoTo-hosted Yealink T42S user guide](https://support.goto.com/download/guide-yealink-t42s?id=00000174-11a9-d2de-a7fe-51a9bbc80000). A controlled, consented test with the actual models, firmware, headset, app, and routing is stronger evidence than a universal timing cutoff.

## Which event/report APIs to use next

- The legacy [Real-time API overview](https://developer.goto.com/GoToConnect/#tag/Real-time-Overview) contains a deprecation notice and restricts new clients. Use modern [Call Events](https://developer.goto.com/GoToConnect/#tag/Call-Events-Overview) and [Call Events Reports](https://developer.goto.com/GoToConnect/#tag/Call-Events-Report-Overview).
- `GET /call-events-report/v1/reports/{conversationSpaceId}` (`cr.v1.read`) provides completed reports with `participants` and `callStates`. This is the implemented import/fetch source. Out-of-order states are sorted, exact duplicates deduplicated, missing/conflicting events flagged, and participant context survives an empty final `ENDING` array. Unknown participant types are ignored. No raw caller details or recordings are persisted by this analyzer.
- For continuous collection, implement notification channels and account subscriptions, verify webhook authenticity, store events before acknowledgment, deduplicate, reorder by conversation/sequence, reconcile gaps, and renew channels/subscriptions. These are planned work, not live ingestion in the current build.
- Historical Contact Center analytics requires the corresponding entitlement/admin role and scopes. Queue caller details can add queue outcomes and agent attribution, but historical analytics is not a substitute for accurate participant ringing observations. Respect its UTC windows, pagination, and completeness delay.
- Presence indicates availability, not queue membership or how someone answered. It should not automatically cause a logout without a separate agreed policy.
- `POST /calls/v2/calls` is click-to-call initiation. Its `autoAnswer` parameter relates to answering the originating leg and is not a supported switch for disabling inbound queue auto answer across brokers.
- Device inventory and find-me/follow-me are implemented read-only. Buttons, models, locations, user activity, call legs, and Call Control may help later tickets, but their existence alone does not supply an auto-answer detector. No calls are placed, answered, or hung up by this implementation.

Sources: [GoTo Connect reference](https://developer.goto.com/GoToConnect/), [Authentication](https://developer.goto.com/Authentication), [refresh-token guide](https://developer.goto.com/guides/Authentication/05_HOW_refreshToken/).

## Expanded queue controls

See [Queue controls](QUEUE-CONTROLS.md) for the verified published operation inventory and current provider discrepancies. Queue on/off and ring-strategy writes are not exposed; generic extension creation/PATCH is restricted to direct extensions. Live metrics use `queueMetricsPeriods`, while the published schema calls the envelope `items`; both are supported.
