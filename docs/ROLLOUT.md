# Test queue rollout

Initial target from the user's screenshot: **GoTo TEST QUEUE, extension 180**. Andrew and Julian were reported logged in. Those names in demo mode are illustrative, not a current GoTo roster. No reset time or instruction embedded in a screenshot overrides the operator's configured schedule.

## Before enabling production changes

1. Connect the authorized administrator and record the actual account key, queue UUID, granted scopes, and role. Discover/read first, with writes disabled. Compare membership against GoTo's admin UI; include paging if the queue is large.
2. Set the live write allowlist to the verified test queue UUID only. Keep all production queues excluded. Confirm direct API requests for a different queue are rejected locally.
3. Have the two test agents verify app and desk phone queue status. Preview, run a manual reset, and compare each result against GoTo. Test whether active calls continue, how quickly removal propagates, and whether multiple devices all leave.
4. Rejoin manually in GoTo. Verify the broker remains logged in after worker ticks. Also test the administrative login action and the documentation inconsistency concerning GoTo-app versus desk-phone calls.
5. Add a temporary **demo** schedule first, then a controlled test-queue schedule at an agreed time. Confirm Eastern local time/day selection, the worker heartbeat, one execution, overlapping schedule deduplication, and broker rejoin behavior. Disable/remove temporary rules afterward.
6. Stop/restart the worker around a due minute. Confirm missed minutes are not replayed late. Review how an interrupted/lost-response run appears; never automatically repeat a potentially completed logout.
7. Compare real detailed call report samples with provider analytics. Verify ringing/connected status semantics, sequence completeness, transfers, parallel devices, queue context, and actual timestamp precision before choosing review thresholds. Do not use the sample threshold as a disciplinary rule.
8. Only after the test results are accepted, extend the allowlist to explicitly selected production queue UUIDs and enable the desired schedules. Weekday 17:00 is a starting default; weekend blast ring does not imply a weekend reset.

## Operating decisions still needed

- Netlify hosts the web app and cloud functions; Supabase supplies individual operator identity and durable state. Configure database backups and monitoring ownership. See [Netlify operations](NETLIFY-OPERATIONS.md).
- Who receives an alert for worker downtime, expired GoTo authorization, partial resets, and provider errors. Invitations and queue/schedule change summaries use SendGrid; outage and reset-failure alerts remain unconfigured.
- Whether any queue needs exclusions for on-call staff, holidays, or active calls. No automatic exemptions or holiday calendar are implemented.
- Whether the business can replace after-hours blast ring with sequential allocation; otherwise, who manages approved phone provisioning and corroborates suspected automation with GoTo.

## Development verification

Automated checks are listed in the README. Browser smoke tests cover the simulated preview/reset and outcome history, schedule forms, sample evidence import, and read-only support controls. These checks cannot validate actual GoTo account permissions, device behavior, event precision, API propagation delay, or business routing fairness.
