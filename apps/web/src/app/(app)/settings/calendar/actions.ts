'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { VaultClient, audit } from '@arvo/db';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { googleCalendar } from '@/lib/google-calendar';

/**
 * Calendar connection management.
 *
 * Connecting is a GET route (`/api/integrations/google-calendar/start`) because
 * it must set a cookie and redirect cross-origin in one response. Everything
 * else — disconnect, choosing a calendar, retrying failed syncs — is a normal
 * server action.
 */

/**
 * Disconnects a calendar.
 *
 * Order matters: revoke at Google, delete our row, then delete the vault secret.
 * Revoking first means that even if the later steps fail, the credential is dead.
 * Deleting the vault entry last means a failure there leaves an orphaned secret
 * rather than a connection row pointing at nothing.
 */
export async function disconnectCalendar(): Promise<Result<null>> {
  const session = await requireCapability('calendar.manage');
  const supabase = await supabaseServer();

  const { data: connection } = await supabase
    .from('calendar_connections')
    .select('id, secret_ref, account_email')
    .eq('tenant_id', session.tenantId)
    .eq('provider', 'google')
    .maybeSingle();

  if (!connection) return err(appError('NOT_FOUND', 'No Google Calendar is connected.'));

  const provider = googleCalendar();
  if (provider && connection.secret_ref) {
    try {
      const refreshToken = await VaultClient.read(connection.secret_ref);
      // `revokeToken` never throws — a Google outage must not prevent someone
      // from disconnecting.
      if (refreshToken) await provider.revokeToken(refreshToken);
    } catch (cause) {
      console.error('[calendar] could not read credential to revoke it', cause);
    }
  }

  const { error } = await supabase
    .from('calendar_connections')
    .delete()
    .eq('id', connection.id)
    .eq('tenant_id', session.tenantId);

  if (error) return err(appError('INTERNAL', 'We could not disconnect the calendar.'));

  if (connection.secret_ref) {
    try {
      await VaultClient.delete(connection.secret_ref);
    } catch (cause) {
      // Orphaned vault entry — unusable now that the row is gone, but worth a log.
      console.error('[calendar] vault secret left orphaned after disconnect', cause);
    }
  }

  /*
   * Meetings that were synced are left with their `external_event_id`. The events
   * already exist on the calendar and the customer has been invited; deleting
   * them because an admin disconnected an integration would cancel real meetings.
   */
  await supabase
    .from('meetings')
    .update({ sync_status: 'skipped', sync_error: null } as never)
    .eq('tenant_id', session.tenantId)
    .in('sync_status', ['pending', 'failed']);

  await audit({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    action: 'channel.state_changed',
    resourceType: 'calendar_connection',
    beforeState: { provider: 'google', account_email: connection.account_email },
    afterState: { provider: 'google', status: 'disconnected' },
  });

  revalidatePath('/settings/calendar');
  return ok(null);
}

const calendarIdSchema = z.object({
  calendarId: z
    .string()
    .trim()
    .min(1, 'Enter a calendar id, or "primary" for the default calendar.')
    .max(300),
});

/** Points sync at a specific calendar within the connected account. */
export async function setTargetCalendar(formData: FormData): Promise<Result<null>> {
  const session = await requireCapability('calendar.manage');

  const parsed = calendarIdSchema.safeParse({ calendarId: formData.get('calendarId') });
  if (!parsed.success) {
    return err(
      appError('VALIDATION', parsed.error.issues[0]?.message ?? 'Enter a calendar id.', {
        field: 'calendarId',
      }),
    );
  }

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('calendar_connections')
    .update({ calendar_id: parsed.data.calendarId } as never)
    .eq('tenant_id', session.tenantId)
    .eq('provider', 'google');

  if (error) return err(appError('INTERNAL', 'We could not save that calendar.'));

  revalidatePath('/settings/calendar');
  return ok(null);
}

/**
 * Requeues every meeting whose sync failed.
 *
 * Exists because the common failure is transient or fixed by reconnecting, and
 * the alternative is asking the customer to rebook meetings that are already
 * agreed with the customer's own client.
 */
export async function retryFailedSyncs(): Promise<Result<{ queued: number }>> {
  const session = await requireCapability('calendar.manage');
  const supabase = await supabaseServer();

  const { data: failed, error: readError } = await supabase
    .from('meetings')
    .select('id')
    .eq('tenant_id', session.tenantId)
    .in('sync_status', ['failed', 'skipped'])
    .in('status', ['scheduled', 'confirmed', 'rescheduled'])
    .gte('starts_at', new Date().toISOString());

  if (readError) return err(appError('INTERNAL', 'We could not look up failed syncs.'));
  if (!failed || failed.length === 0) return ok({ queued: 0 });

  /*
   * Enqueued through `app.enqueue_job`, the RPC authenticated users call — it
   * derives the tenant from the caller's own JWT claim, so this cannot queue work
   * against another tenant even if a meeting id were forged.
   */
  for (const meeting of failed) {
    const { error } = await supabase.rpc('enqueue_job', {
      p_kind: 'sync_calendar_event',
      p_payload: { meetingId: meeting.id, action: 'create' },
    });
    if (error) {
      console.error('[calendar] could not enqueue retry', { meetingId: meeting.id, error });
      return err(appError('INTERNAL', 'We could not queue the retries. Try again in a moment.'));
    }
  }

  await supabase
    .from('meetings')
    .update({ sync_status: 'pending', sync_error: null } as never)
    .eq('tenant_id', session.tenantId)
    .in('id', failed.map((m) => m.id));

  revalidatePath('/settings/calendar');
  return ok({ queued: failed.length });
}
