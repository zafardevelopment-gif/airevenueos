import { GoogleCalendarProvider, CalendarProviderError } from '@arvo/providers';
import { VaultClient, notify } from '@arvo/db';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * Pushes a meeting to the tenant's connected calendar.
 *
 * Deliberately a queued job rather than an inline call from `book_meeting`:
 * Google being slow or down must never fail a booking the customer has already
 * been told about. The meeting exists in our database first; the calendar is a
 * downstream projection of it.
 *
 * Access tokens are minted here from the stored refresh token and never
 * persisted. One extra HTTP call per sync buys the property that a database dump
 * contains no usable Google credential with a live one-hour window.
 */

export interface SyncCalendarEventPayload {
  meetingId: string;
  action: 'create' | 'update' | 'delete';
}

class NonRetryableJobError extends Error {
  readonly retryable = false;
}

export const syncCalendarEvent: JobHandler = async (job) => {
  const payload = job.payload as unknown as SyncCalendarEventPayload;
  const db = serviceClient();

  const { data: meeting } = await db
    .from('meetings')
    .select(
      'id, tenant_id, lead_id, title, notes, starts_at, ends_at, status, provider, external_event_id, attendees, sync_status',
    )
    .eq('id', payload.meetingId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (!meeting) {
    throw new NonRetryableJobError(`Meeting ${payload.meetingId} not found`);
  }

  const { data: connection } = await db
    .from('calendar_connections')
    .select('id, provider, secret_ref, calendar_id, account_email, status')
    .eq('tenant_id', job.tenant_id)
    .eq('provider', 'google')
    .maybeSingle();

  /*
   * No connection is a resting state, not a failure. `skipped` is what tells the
   * OAuth callback which meetings to requeue when a calendar is finally
   * connected, and it is what stops the meetings list from warning about
   * something the tenant never asked for.
   */
  if (!connection?.secret_ref || connection.status !== 'connected') {
    await db
      .from('meetings')
      .update({ sync_status: 'skipped', sync_error: null } as never)
      .eq('id', meeting.id);
    return;
  }

  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    // A misconfigured worker, not a tenant problem — do not mark the meeting
    // failed and alarm the customer about our own deployment.
    throw new NonRetryableJobError(
      'GOOGLE_OAUTH_CLIENT_ID/SECRET are not set on the worker, so calendar sync cannot run.',
    );
  }

  const provider = new GoogleCalendarProvider(clientId, clientSecret);

  const refreshToken = await VaultClient.read(connection.secret_ref);
  if (!refreshToken) {
    await markConnectionBroken(
      connection.id,
      job.tenant_id,
      'The stored calendar credential is missing. Reconnect Google Calendar.',
    );
    throw new NonRetryableJobError('Calendar refresh token missing from vault');
  }

  try {
    const { accessToken } = await provider.refreshAccessToken(refreshToken);
    const calendarId = connection.calendar_id || 'primary';

    // A cancelled meeting is a delete regardless of what the job asked for — the
    // job may have been queued before the cancellation landed.
    const action = meeting.status === 'cancelled' ? 'delete' : payload.action;

    if (action === 'delete') {
      if (meeting.external_event_id) {
        await provider.deleteEvent(accessToken, calendarId, meeting.external_event_id);
      }
      await db
        .from('meetings')
        .update({
          sync_status: 'synced',
          sync_error: null,
          external_event_id: null,
          last_synced_at: new Date().toISOString(),
        } as never)
        .eq('id', meeting.id);
      return;
    }

    const { data: tenant } = await db
      .from('tenants')
      .select('timezone')
      .eq('id', job.tenant_id)
      .maybeSingle();

    const attendeeEmails = extractAttendeeEmails(meeting.attendees);

    const eventInput = {
      title: meeting.title,
      ...(meeting.notes ? { description: meeting.notes } : {}),
      startsAt: new Date(meeting.starts_at),
      endsAt: new Date(meeting.ends_at),
      /*
       * The tenant's timezone, not the server's. A meeting stored as an instant is
       * unambiguous, but Google renders recurring/all-day logic and reminders
       * against the event's zone, and an Indian SMB's calendar should not read in
       * UTC.
       */
      timeZone: tenant?.timezone ?? 'Asia/Kolkata',
      attendeeEmails,
      // Only worth a Meet link if someone external is actually invited.
      createConferenceLink: attendeeEmails.length > 0,
      idempotencyKey: meeting.id,
    };

    /*
     * Update when we already hold an event id, regardless of what the job said.
     * A `create` that is retried after a successful-but-unrecorded first attempt
     * would otherwise produce a duplicate event on the customer's calendar.
     */
    const result = meeting.external_event_id
      ? await provider.updateEvent(
          accessToken,
          calendarId,
          meeting.external_event_id,
          eventInput,
        )
      : await provider.createEvent(accessToken, calendarId, eventInput);

    await db
      .from('meetings')
      .update({
        provider: 'google',
        external_event_id: result.externalEventId,
        ...(result.meetingUrl ? { meeting_url: result.meetingUrl } : {}),
        sync_status: 'synced',
        sync_error: null,
        last_synced_at: new Date().toISOString(),
      } as never)
      .eq('id', meeting.id);

    await db
      .from('calendar_connections')
      .update({ last_synced_at: new Date().toISOString(), error_message: null } as never)
      .eq('id', connection.id);
  } catch (cause) {
    const isCalendarError = cause instanceof CalendarProviderError;
    const message = isCalendarError ? cause.message : 'Calendar sync failed unexpectedly.';

    await db
      .from('meetings')
      .update({ sync_status: 'failed', sync_error: message } as never)
      .eq('id', meeting.id);

    /*
     * A dead refresh token affects every future meeting, not just this one, so it
     * is escalated to the connection and surfaced to admins. Everything else is a
     * transient per-meeting failure the queue can retry.
     */
    if (isCalendarError && (cause.kind === 'reauth_required' || cause.kind === 'auth')) {
      await markConnectionBroken(connection.id, job.tenant_id, message);
      throw new NonRetryableJobError(message);
    }

    throw cause;
  }
};

async function markConnectionBroken(
  connectionId: string,
  tenantId: string,
  message: string,
): Promise<void> {
  const db = serviceClient();

  await db
    .from('calendar_connections')
    .update({ status: 'error', error_message: message } as never)
    .eq('id', connectionId);

  const { data: admins } = await db
    .from('user_profiles')
    .select('id')
    .eq('tenant_id', tenantId)
    .in('role', ['owner', 'admin']);

  for (const admin of admins ?? []) {
    await notify({
      tenantId,
      userId: admin.id,
      kind: 'calendar_sync_failed',
      title: 'Calendar disconnected',
      body: `${message} Meetings are still being recorded, but they are not reaching your calendar.`,
      link: '/settings/calendar',
      severity: 'warning',
    });
  }
}

/**
 * Reads attendee emails out of the jsonb column defensively.
 *
 * `attendees` is `jsonb` with no enforced shape, so it can contain anything a
 * past or future writer put there. Sending a malformed entry to Google rejects
 * the whole event, so anything that is not a plausible email is dropped rather
 * than allowed to fail the sync.
 */
function extractAttendeeEmails(attendees: unknown): string[] {
  if (!Array.isArray(attendees)) return [];

  return attendees
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object' && 'email' in entry) {
        const email = (entry as { email?: unknown }).email;
        return typeof email === 'string' ? email : null;
      }
      return null;
    })
    .filter((email): email is string => typeof email === 'string' && email.includes('@'));
}
