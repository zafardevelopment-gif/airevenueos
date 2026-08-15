# Sprint 2 — Google Calendar OAuth + real meeting booking

Closes item **B1** from `ROADMAP-GAPS-AND-SEQUENCE.md`, and a larger gap found while doing it.

---

## The gap that mattered more than B1

`ROADMAP-GAPS-AND-SEQUENCE.md` recorded B1 as "the AI qualifies a lead and then has nowhere to put the meeting," on the basis of the comment in `settings/calendar/page.tsx` claiming *"Meetings booked by the AI already work today independent of this."*

That comment was wrong. `book_meeting` was declared in `CONVERSATION_TOOLS` and validated in `validateToolArguments`, but `process-message.ts` never executed it:

```ts
// Tool execution (booking, payment links, template sends) is implemented
// per-tool as each lands in later phases; validated calls are logged here
console.warn('[process-message] tool call ready for execution', { … });
```

**Nothing ever inserted a row into `meetings`.** The AI could tell a customer "you're booked for Tuesday at 4" and no meeting existed anywhere — not in our database, let alone on a calendar. That is worse than not offering to book at all, because the customer walks away believing they have a commitment.

So this sprint has two halves: make booking real, then sync it.

---

## What changed

### Making booking real

| File | Change |
|---|---|
| `apps/worker/src/jobs/tools/book-meeting.ts` | **New.** Executes the tool: picks the earliest proposed time, refuses times in the past, clamps duration to 1–480 min, resolves the lead as attendee, inserts the `meetings` row, enqueues the calendar sync |
| `apps/worker/src/jobs/process-message.ts` | Calls it. Notifies every owner/admin/manager/agent that a meeting was booked |
| `supabase/migrations/0024_calendar_oauth.sql` | `meetings.notes` — the tool has always accepted a `notes` argument with nowhere to put it |
| `packages/db/src/notify.ts` | `meeting_booked`, `calendar_sync_failed` notification kinds |

Idempotency is on `(conversation_id, starts_at)` rather than a database constraint, because a lead legitimately books twice at different times. A retried job finds the existing row and returns it.

The other tools (payment links, template sends, brochure emails) are still logged rather than executed — each needs its own path through `guardOutbound`, and pretending otherwise would be worse than an honest log. Booking was singled out because it is the only tool whose failure the customer has *already been told* succeeded.

### Google Calendar OAuth

| File | Change |
|---|---|
| `supabase/migrations/0024_calendar_oauth.sql` | `calendar_connections`: `account_email`, `calendar_id`, `granted_scopes`, `last_synced_at`. `meetings`: `sync_status`, `sync_error`, `last_synced_at` + partial index |
| `packages/providers/src/calendar/types.ts` | **New.** Provider interface, split into a one-time authorisation leg and a repeated data leg |
| `packages/providers/src/calendar/google.ts` | **New.** Real adapter — authorisation URL, code exchange, token refresh, events insert/patch/delete, revoke |
| `packages/providers/src/calendar/google.test.ts` | **New.** 23 tests — all passing |
| `apps/web/src/lib/google-calendar.ts` | **New.** Shared redirect URI + signed, tenant-bound OAuth state |
| `api/integrations/google-calendar/start/route.ts` | **New.** Sets state cookie and redirects to Google in one response |
| `api/integrations/google-calendar/callback/route.ts` | **New.** Verifies state → exchanges code → vault → connection row → requeues skipped meetings |
| `apps/worker/src/jobs/sync-calendar-event.ts` | **New.** Mints an access token, creates/updates/deletes the event, writes back the result |
| `apps/worker/src/index.ts` | Registers `sync_calendar_event` |
| `(app)/settings/calendar/{page,actions,connection-panel}.tsx` | Real connect / reconnect / disconnect / choose-calendar / retry UI, replacing the honest-gap stub |
| `(app)/meetings/page.tsx` | Distinguishes "failed to sync" from "no calendar connected"; shows the Meet link |
| `packages/config/src/env.ts`, `.env.example` | `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET`, both optional |

---

## Design decisions worth defending

**Access tokens are never stored.** Only the refresh token goes to the vault. The sync job mints an access token per run — one extra HTTP call, in exchange for a database that contains no live Google credential. The adapter also shortens every expiry by 60 s, so a token cannot lapse between our check and Google receiving the request.

**`prompt=consent` on reconnect.** Google issues a refresh token *only on first consent*. A silent re-authorisation returns an access token and nothing to persist — producing a connection that works for an hour and then dies permanently. `exchangeCode` therefore treats a missing refresh token as a hard error rather than storing half a connection, and the Reconnect button forces the consent screen.

**`invalid_grant` is `reauth_required`, not retryable.** Revocation, a password change, or six months idle all produce it. Classified as non-retryable and escalated to the *connection* (status `error` + admin notification) rather than retried per-meeting, so one dead credential does not burn the queue's retry budget on every future meeting.

**OAuth state is signed and tenant-bound.** The nonce in an httpOnly cookie stops CSRF; the tenant id inside the signed payload stops a user grafting a connection onto a different workspace, and the callback checks it against the session's tenant as well. `sameSite: lax`, not `strict` — `strict` would withhold the cookie on Google's top-level redirect back and every callback would fail.

**Narrow scopes: `calendar.events`, not `calendar`.** We create, update and delete events and never touch settings, ACLs, or other people's calendars. Also materially easier to get through Google's OAuth verification, which is the real schedule risk here.

**Sync is a queued job, not an inline call.** Google being slow must never fail a booking the customer has already been told about. The meeting exists in our database first; the calendar is a downstream projection.

**`skipped` is a resting state, not an error.** No calendar connected is a legitimate condition. Distinguishing it from `failed` is what lets the meetings page warn about only the second — and what lets the OAuth callback find and requeue everything booked before the connection existed, which is exactly the window in which a new customer books their first demos.

**A `create` becomes an `update` if we already hold an event id.** Otherwise a retry after a successful-but-unrecorded first attempt puts a duplicate on the customer's calendar. Deletes treat 404/410 as success for the same reason.

**Disconnect does not delete existing events.** The customer was invited and the meeting is real. Cancelling actual meetings because an admin unhooked an integration would be the wrong trade.

---

## Verification performed

- `packages/providers` calendar adapter: `tsc --noEmit` clean under the repo's `strict` + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess`, and **23/23 tests pass** (51/51 including the Razorpay suite).
- Every other changed file: syntax and local type checks clean.
- A full `pnpm typecheck` was **not** run — the workspace `node_modules` is a pnpm store built on Windows and does not resolve in the Linux toolchain used for this pass.

> **Run `pnpm typecheck && pnpm lint && pnpm test` locally before merging.** `packages/db/src/generated/database.types.ts` was hand-edited again for the 0024 columns — apply the migration and run `pnpm db:types` to replace it with the real thing.

---

## Manual steps before calendar sync works

1. **Google Cloud console** → APIs & Services → **enable the Google Calendar API**.
2. Create an **OAuth 2.0 Web application** client.
3. Add this **exact** authorised redirect URI — Google string-matches it, including scheme, port and trailing path:
   `<NEXT_PUBLIC_APP_URL>/api/integrations/google-calendar/callback`
4. Set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` on **both** the web app and the worker. The worker reads them independently; setting them only on the web app means connecting works and syncing does not.
5. **Apply migration 0024**, then `pnpm db:types`.
6. **Start Google's OAuth verification now, not later.** Both scopes are classed as sensitive. Until the app is verified you are limited to ~100 test users and the consent screen shows an "unverified app" warning. Verification takes weeks and needs a privacy policy URL and a demo video — the privacy policy from Sprint 1 satisfies the first.
7. Test end to end: connect → have the AI book a meeting (or insert a `meetings` row and enqueue `sync_calendar_event`) → confirm the event appears with the attendee invited → cancel and confirm it disappears → revoke access at `myaccount.google.com` and confirm the connection flips to `error` with an admin notification.

---

## Known gaps left open

- **No `freebusy` check before proposing times.** The AI can book over something already on the calendar. The provider interface has room for it; the conversation engine would need to fetch availability before proposing, which is a change to the prompt flow rather than to this code.
- **No reschedule path from the customer's side.** Editing a meeting in the app syncs, but a customer replying "can we move it to Thursday?" is not wired to a tool — there is no `reschedule_meeting` tool at all.
- **No inbound sync.** If someone moves or deletes the event *in Google*, we do not hear about it. That needs a `watch` channel subscription with periodic renewal.
- **`sync_status = 'pending'` has no sweeper.** If the enqueue after a booking fails, the meeting sits at `pending` until someone presses Retry. The partial index `meetings_sync_pending_idx` exists for a scheduled sweep; that scheduler is not written.
- **Outlook is still absent.** Per the Phase 0 decision, deliberately.
- **Timezone comes from the tenant, not the lead.** A lead in a different zone sees the event in their own calendar correctly (the instant is unambiguous), but the AI's spoken confirmation is not timezone-aware.
