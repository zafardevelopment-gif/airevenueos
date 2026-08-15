-- 0024_calendar_oauth
--
-- Closes gap B1 (Google Calendar OAuth) at the schema level.
--
-- `calendar_connections` (migration 0016) was created ahead of the OAuth work
-- with only the columns a settings screen needed to *display* a connection:
-- provider, secret_ref, status, error_message. A real OAuth connection needs
-- four more facts, and a meeting needs somewhere to record why a sync failed.

-- ---------------------------------------------------------------------------
-- calendar_connections
-- ---------------------------------------------------------------------------

alter table calendar_connections
  add column account_email    text,
  add column calendar_id      text not null default 'primary',
  add column granted_scopes   text[] not null default '{}',
  add column last_synced_at   timestamptz;

comment on column calendar_connections.secret_ref is
  'Vault id of the OAuth *refresh* token only. Access tokens are minted on '
  'demand and never stored — a stored access token is a credential with a '
  'one-hour blast radius for no benefit, since minting one costs a single '
  'HTTP call the sync job is already making.';

comment on column calendar_connections.account_email is
  'The Google account that authorised the connection. Shown in settings so an '
  'admin can tell whose calendar is being written to — the commonest support '
  'question is "why is this appearing on my calendar and not the team''s".';

comment on column calendar_connections.calendar_id is
  'Target calendar within the account. ''primary'' is that account''s default '
  'calendar; a tenant that wants a dedicated "Sales demos" calendar sets its id here.';

comment on column calendar_connections.granted_scopes is
  'Scopes Google actually granted, which can be narrower than what was '
  'requested — the user may untick a permission on the consent screen. Recorded '
  'so a sync failure can say "reconnect and allow calendar access" rather than '
  'a generic 403.';

-- ---------------------------------------------------------------------------
-- meetings: sync outcome
-- ---------------------------------------------------------------------------

/*
 * `provider` and `external_event_id` already existed (0016) to hold the result
 * of a successful sync. What was missing is the failure case: without it, a
 * meeting that could not reach the calendar is indistinguishable from one that
 * was never meant to sync, and the tenant silently misses a demo.
 */
alter table meetings
  add column sync_status  text not null default 'pending'
                            check (sync_status in ('pending', 'synced', 'failed', 'skipped')),
  add column sync_error   text,
  add column last_synced_at timestamptz,
  /*
   * What to cover in the meeting, as the AI understood it. The `book_meeting`
   * tool has always accepted a `notes` argument (packages/core/src/conversation/
   * tools.ts) with nowhere to put it — it becomes the calendar event description,
   * which is the only place the human taking the meeting will actually read it.
   */
  add column notes        text;

comment on column meetings.sync_status is
  '''skipped'' means no calendar is connected — a legitimate resting state, not '
  'an error. ''failed'' means we tried and could not, and sync_error says why. '
  'Distinguishing the two is what lets the meetings list warn about only the '
  'second.';

-- Existing rows predate calendar sync entirely; none of them was ever going to
-- reach a calendar, so 'skipped' is the honest backfill rather than 'pending'.
update meetings set sync_status = 'skipped' where external_event_id is null;

-- Lets the sync job find work without scanning the table.
create index meetings_sync_pending_idx
  on meetings(tenant_id, starts_at)
  where sync_status in ('pending', 'failed');

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

/*
 * No policy changes. `calendar_connections` is already owner/admin-write and
 * tenant-read (0016), which is exactly right for the OAuth callback: it runs
 * with the authorising admin's own session, so the connection row is written
 * under RLS rather than through a service-role bypass. Only the vault write
 * needs elevation, and `VaultClient` is already the sanctioned surface for it.
 *
 * `meetings` keeps its existing agent-write policy; the new sync columns are
 * written by the worker (service role) and by the callback, never by a form.
 */
