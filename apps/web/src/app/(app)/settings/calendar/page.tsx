import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardHeader, Badge, Alert } from '@arvo/ui';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { ConnectionPanel, type CalendarConnectionSnapshot } from './connection-panel';

export const metadata: Metadata = { title: 'Calendar integration' };

const STATUS_TONE: Record<string, 'teal' | 'amber' | 'coral' | 'steel'> = {
  connected: 'teal',
  disconnected: 'steel',
  error: 'coral',
};

/** Copy for each way the OAuth round trip can end, keyed by the `detail` param. */
const FAILURE_COPY: Record<string, string> = {
  cancelled: 'You cancelled on the Google consent screen. Nothing was changed.',
  scope_declined:
    'Calendar access was not granted. Connect again and leave the calendar permission ticked — without it we cannot create events.',
  no_refresh_token:
    'Google did not issue a long-lived credential, which happens when this app is already authorised. Remove it at myaccount.google.com → Data & privacy → Third-party apps, then connect again.',
  not_configured: 'Calendar sync is not configured on this deployment.',
  state_missing: 'The connection attempt expired. Please try again.',
  state_expired: 'The connection attempt expired. Please try again.',
  state_mismatch: 'That connection attempt could not be verified. Please start again.',
  state_malformed: 'That connection attempt could not be verified. Please start again.',
  state_tenant_mismatch:
    'That connection was started for a different workspace. Please start again from this one.',
  no_code: 'Google did not return an authorisation code. Please try again.',
  exchange_failed: 'Google rejected the connection. Please try again.',
  vault_failed: 'We could not store the credential securely, so the connection was cancelled.',
  save_failed: 'We could not save the connection. Please try again.',
};

/**
 * Calendar integration settings (screen 49).
 *
 * Previously a read-only screen documenting its own gap. The OAuth flow is now
 * real — see `apps/web/src/app/api/integrations/google-calendar/`.
 *
 * Outlook is intentionally still absent. The Phase 0 decision was Google only for
 * MVP, and listing a provider that cannot be connected is the pattern this screen
 * used to be an example of.
 */
export default async function CalendarSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ calendar?: string; detail?: string }>;
}) {
  const session = await requireCapability('calendar.manage');
  const supabase = await supabaseServer();
  const params = await searchParams;

  const { data: connection } = await supabase
    .from('calendar_connections')
    .select('provider, status, account_email, calendar_id, error_message, connected_at, last_synced_at')
    .eq('tenant_id', session.tenantId)
    .eq('provider', 'google')
    .maybeSingle();

  /*
   * Counted rather than listed: the number is what tells an admin whether
   * anything is wrong, and the meetings page is where they would go to see which.
   * Only upcoming meetings count — a past meeting that never synced is no longer
   * actionable.
   */
  const nowIso = new Date().toISOString();
  const liveStatuses = ['scheduled', 'confirmed', 'rescheduled'];

  const { count: failedCount } = await supabase
    .from('meetings')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', session.tenantId)
    .eq('sync_status', 'failed')
    .in('status', liveStatuses)
    .gte('starts_at', nowIso);

  const { count: skippedCount } = await supabase
    .from('meetings')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', session.tenantId)
    .eq('sync_status', 'skipped')
    .in('status', liveStatuses)
    .gte('starts_at', nowIso);

  const snapshot: CalendarConnectionSnapshot = {
    connected: connection?.status === 'connected',
    status: connection?.status ?? 'disconnected',
    accountEmail: connection?.account_email ?? null,
    calendarId: connection?.calendar_id ?? 'primary',
    errorMessage: connection?.error_message ?? null,
    lastSyncedAt: connection?.last_synced_at ?? null,
    failedMeetings: failedCount ?? 0,
    skippedMeetings: skippedCount ?? 0,
  };

  /*
   * Read from `process.env` directly rather than `serverEnv()`: this is a boolean
   * "is the feature available" check, and touching the validated env accessor
   * would make an unrelated misconfiguration elsewhere throw on this page.
   */
  // eslint-disable-next-line no-restricted-properties
  // eslint-disable-next-line no-restricted-properties`n  const configured = Boolean(
    // eslint-disable-next-line no-restricted-properties
    process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET,
  );

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Calendar integration
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Put every meeting your AI employees book onto a real calendar.
        </p>
      </div>

      {params.calendar === 'connected' && (
        <Alert tone="teal" title="Google Calendar connected">
          New meetings will appear on that calendar, with the customer invited. Anything already
          booked has been queued to sync.
        </Alert>
      )}

      {params.calendar === 'error' && (
        <Alert tone="coral" title="Could not connect">
          {FAILURE_COPY[params.detail ?? ''] ?? 'Something went wrong. Please try again.'}
        </Alert>
      )}

      <Card>
        <CardHeader
          title="Google Calendar"
          action={
            <Badge tone={STATUS_TONE[snapshot.status] ?? 'steel'}>
              {snapshot.status === 'error' ? 'needs attention' : snapshot.status}
            </Badge>
          }
        />
        <ConnectionPanel connection={snapshot} configured={configured} />
      </Card>

      <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
        Meetings are recorded whether or not a calendar is connected — see{' '}
        <Link href="/meetings" className="text-[var(--signal-amber)]">
          Meetings
        </Link>
        . Outlook is not supported yet.
      </p>
    </div>
  );
}
