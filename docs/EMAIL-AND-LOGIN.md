# Invitations, notifications and the two NTS email domains

## Invite an operator

An administrator opens **Operators**, enters the person's name, email and role, and selects **Send invitation**. The administrator does not choose or receive a password. A pending invitation appears in the operator list. The recipient opens the email, chooses and confirms a password of at least 12 characters, then signs in automatically.

For a pending invitation, use **Resend invitation** if the original link expires. For an existing account, **Send password link** lets that person choose a new password. Disabled operators must be enabled before a link can be sent. Other administrators cannot send password links for, disable, or change the integration owner's account.

Email acceptance by SendGrid is displayed separately from actual delivery. Check SendGrid Email Activity for delivery, suppression, bounce or spam reports. A failed or uncertain send leaves the pending operator available for resend. A timeout can follow an accepted message; inspect SendGrid before retrying. Invitations are not automatically resent.

Invitation links are native Supabase one-use invite/recovery tokens delivered through SendGrid. They expire according to the project's email OTP expiry configuration. Link tokens use URL fragments and are removed from browser history after the page opens. GET requests and link preview/scanner visits do not redeem them: a human submits the password form before verification. After verification, a short, encrypted HttpOnly setup cookie permits a failed password save to be retried. Normal app access is withheld until initial password setup finishes. Reusing a redeemed or expired email link requires a new link from an administrator.

## Either domain, one identity

In this application, `name@ntslogistics.com` and `name@nationwidetransportservices.com` resolve to the same mailbox identity for every employee. Sign-in accepts either domain, without changing the person's existing Auth UUID, role, password, or the integration owner's ID. Newly invited corporate accounts use `@ntslogistics.com` as the canonical address. External addresses and plus-addresses are not merged.

Creating a second account through the other domain is rejected. If separate accounts already exist for both aliases, sign-in/inviting fails with a duplicate-account message and Operators flags the conflict. The app never merges roles or chooses one of two conflicting accounts automatically. Resolve such a conflict under the integration owner's supervision, preserving the intended user's access and audit history.

This is application-level identity handling based on the organization's confirmation that both domains deliver to the same inbox. It does not alter DNS, mail routing, Microsoft/Google accounts, other applications, or Supabase's direct email/password API. Other apps can adopt the same server-side resolver in `lib/email-identity.ts` and `lib/supabase.ts` after their own duplicate-account review. SalesTrack was not changed.

## Queue and schedule summaries

Each successful bulk queue access change sends **one summary per enabled application administrator**, rather than one message per queue. Each recipient gets a private copy. Alias addresses are deduplicated so the same mailbox receives only one copy. New, edited and removed reset schedules also produce a single summary. The email includes the actor, Eastern timestamp, affected queue names/extensions and schedule details. Identical saves and queue actions that make no effective change send no email.

Queue access means whether this application may perform membership changes. It does not turn GoTo incoming calls on/off or change blast ring/round robin. Schedule edits do not immediately execute a reset. Actual broker membership changes, individual call events and pickup-review observations do not currently trigger email. Suspected auto-answer behavior is still a review signal; no automated accusation emails are implemented.

Demo queue/schedule changes send no operational notifications. Email failure does not roll back a successfully saved queue/schedule change. The UI reports the saved change and email status, and Activity records failures. Configuration edits are serialized to avoid duplicate summaries from concurrent saves. There is no automatic retry queue or guaranteed-delivery SLA; SendGrid activity is the delivery record.

## Server setup and verification

Set these private server variables in `.env.local` and Netlify's **production** context, with Functions scope:

```dotenv
SENDGRID_API_KEY=YOUR_MAIL_SEND_API_KEY
SENDGRID_FROM_EMAIL=YOUR_VERIFIED_SENDER_EMAIL
SENDGRID_FROM_NAME=NTS Queue Operations
```

The sender must be verified/authenticated in SendGrid. The API key is never sent to the browser. Click and open tracking are disabled, so password links are not rewritten. `SENDGRID_ENCRYPTION_KEY` is not needed for this environment-based sending path. The app continues to use `TOKEN_ENCRYPTION_KEY` for its own encrypted cookies and GoTo tokens.

Apply `202612090002_operator_invitations.sql` before deploying: it adds invitation/password completion timestamps and allows each authenticated operator to read those fields on their own enabled record. Existing operators remain active. New pending invitees cannot enter the application before completing password setup.

```bash
npm run db:push:dry
npm run db:push
npm test
npm run lint
npm run build
npm run email:verify
```

`email:verify` uses the private production config, validates SendGrid in sandbox mode, creates a temporary viewer, redeems a native invitation, sets a random test password, verifies both sign-in domains, checks token replay rejection and removes the temporary account. No email is delivered and no GoTo request is sent. It reports existing alias conflicts before proceeding.

After deploying, `npm run deploy:verify` checks the site/auth/background job configuration. `npm run email:verify:deployed` creates a temporary viewer and verifies the deployed password setup cookies, pending-access gate and both-domain sign-in, then removes that user. It sends no email and makes only GoTo read requests. Actual inbox delivery can be checked when an administrator sends the first intended invitation. If an email does not arrive, review SendGrid delivery/suppression records and sender authentication before issuing another link.

References: [Supabase generateLink](https://supabase.com/docs/reference/javascript/auth-admin-generatelink), [Supabase email templates and link tracking](https://supabase.com/docs/guides/auth/auth-email-templates), [SendGrid Mail Send](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send), [SendGrid sandbox mode](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/sandbox-mode).
