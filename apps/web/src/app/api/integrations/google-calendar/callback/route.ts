import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { VaultClient, audit } from '@arvo/db';
import { CalendarProviderError } from '@arvo/providers';
import { requireCapability, supabaseServer } from '@/lib/auth';
import {
  googleCalendar,
  googleCalendarRedirectUri,
  verifyState,
  calendarSettingsUrl,
  OAUTH_STATE_COOKIE,
} from '@/lib/google-calendar';

/**
 * OAuth leg 2 — Google returns here with an authorisation code.
 *
 * Order of operations matters and is deliberate:
 *
 *   1. Verify state BEFORE spending the code. An unverified code exchange is a
 *      CSRF hole: an attacker's code would be redeemed against the victim's
 *      tenant.
 *   2. Check the state's tenant against the session's tenant. State is signed, so
 *      it cannot be edited — but a user who switched tenants mid-flow would
 *      otherwise graft a connection onto the wrong one.
 *   3. Store the refresh token in the vault BEFORE writing the connection row. If
 *      the row were written first and the vault write failed, we would have a
 *      connection marked `connected` with no credential behind it.
 *
 * The connection row is written through the *user's* RLS-scoped client, not the
 * service role: `calendar_connections` is already owner/admin-writable within a
 * tenant (0016), so no elevation is needed. Only the vault write is elevated, and
 * `VaultClient` is the sanctioned surface for that.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const session = await requireCapability('calendar.manage');
  const url = new URL(request.url);

  const clearStateCookie = (response: NextResponse): NextResponse => {
    response.cookies.delete({
      name: OAUTH_STATE_COOKIE,
      path: '/api/integrations/google-calendar',
    });
    return response;
  };

  const fail = (detail: string): NextResponse =>
    clearStateCookie(
      NextResponse.redirect(new URL(calendarSettingsUrl('error', detail), request.url)),
    );

  // The user pressed "Cancel" on Google's consent screen. Not an error worth
  // shouting about — return quietly.
  const googleError = url.searchParams.get('error');
  if (googleError) {
    return fail(googleError === 'access_denied' ? 'cancelled' : googleError);
  }

  const store = await cookies();
  const verification = verifyState(
    url.searchParams.get('state'),
    store.get(OAUTH_STATE_COOKIE)?.value,
  );
  if (!verification.valid) return fail(`state_${verification.reason}`);

  if (verification.state.tenantId !== session.tenantId) {
    console.error('[gcal:callback] state tenant does not match session tenant', {
      stateTenant: verification.state.tenantId,
      sessionTenant: session.tenantId,
    });
    return fail('state_tenant_mismatch');
  }

  const code = url.searchParams.get('code');
  if (!code) return fail('no_code');

  const provider = googleCalendar();
  if (!provider) return fail('not_configured');

  let tokens;
  let account;
  try {
    tokens = await provider.exchangeCode(code, googleCalendarRedirectUri());
    account = await provider.getAccount(tokens.accessToken);
  } catch (cause) {
    console.error('[gcal:callback] code exchange failed', cause);
    return fail(
      cause instanceof CalendarProviderError && cause.kind === 'reauth_required'
        ? 'no_refresh_token'
        : 'exchange_failed',
    );
  }

  /*
   * A user can untick a permission on the consent screen. Refusing here — rather
   * than storing a connection that 403s on its first event — means the failure is
   * explained at the moment it can still be fixed by clicking Connect again.
   */
  if (!tokens.grantedScopes.some((scope) => scope.includes('calendar.events'))) {
    await provider.revokeToken(tokens.refreshToken as string);
    return fail('scope_declined');
  }

  const supabase = await supabaseServer();

  // Reuse the existing vault entry on reconnect so credential history does not
  // accumulate orphaned secrets.
  const { data: existing } = await supabase
    .from('calendar_connections')
    .select('id, secret_ref')
    .eq('tenant_id', session.tenantId)
    .eq('provider', 'google')
    .maybeSingle();

  let secretRef: string;
  try {
    secretRef = await VaultClient.store(
      tokens.refreshToken as string,
      `calendar:google:${session.tenantId}`,
      existing?.secret_ref ?? undefined,
    );
  } catch (cause) {
    console.error('[gcal:callback] vault write failed', cause);
    // Do not leave a live grant we cannot use.
    await provider.revokeToken(tokens.refreshToken as string);
    return fail('vault_failed');
  }

  const { error: writeError } = await supabase.from('calendar_connections').upsert(
    {
      tenant_id: session.tenantId,
      provider: 'google',
      secret_ref: secretRef,
      account_email: account.email,
      granted_scopes: [...tokens.grantedScopes],
      connected_by: session.userId,
      connected_at: new Date().toISOString(),
      status: 'connected',
      error_message: null,
    } as never,
    { onConflict: 'tenant_id,provider' },
  );

  if (writeError) {
    console.error('[gcal:callback] connection write failed', writeError);
    return fail('save_failed');
  }

  /*
   * Audited as a channel state change: from a compliance standpoint, connecting
   * an external calendar is granting a third party visibility of customer names
   * and meeting times, which is exactly the class of change an auditor asks about.
   */
  await audit({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    action: 'channel.state_changed',
    resourceType: 'calendar_connection',
    afterState: {
      provider: 'google',
      account_email: account.email,
      status: 'connected',
      granted_scopes: tokens.grantedScopes,
    },
  });

  /*
   * Meetings that could not sync while disconnected are put back in the queue.
   * Without this, everything booked before the connection existed stays invisible
   * on the calendar — which is precisely the window in which a new customer books
   * their first demos.
   */
  const { error: requeueError } = await supabase
    .from('meetings')
    .update({ sync_status: 'pending', sync_error: null } as never)
    .eq('tenant_id', session.tenantId)
    .eq('sync_status', 'skipped')
    .in('status', ['scheduled', 'confirmed', 'rescheduled'])
    .gte('starts_at', new Date().toISOString());

  if (requeueError) {
    // Not fatal: the connection works, only the backfill did not happen.
    console.error('[gcal:callback] could not requeue skipped meetings', requeueError);
  }

  return clearStateCookie(
    NextResponse.redirect(new URL(calendarSettingsUrl('connected'), request.url)),
  );
}
