import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { clientEnv, serverEnv } from '@arvo/config';
import { GoogleCalendarProvider } from '@arvo/providers';

/**
 * Shared plumbing for the Google Calendar OAuth legs.
 *
 * Lives in `lib` rather than inside either route because both routes need the
 * identical redirect URI and the identical state secret, and a mismatch between
 * them is the single most common OAuth bug — Google compares the redirect URI as
 * an exact string on both the authorisation request and the code exchange.
 */

export const OAUTH_STATE_COOKIE = 'gcal_oauth_state';
export const OAUTH_STATE_TTL_SECONDS = 600;

export function googleCalendarRedirectUri(): string {
  return `${clientEnv.NEXT_PUBLIC_APP_URL}/api/integrations/google-calendar/callback`;
}

/** Null when the deployment has no Google credentials — callers degrade, not crash. */
export function googleCalendar(): GoogleCalendarProvider | null {
  const env = serverEnv();
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) return null;
  return new GoogleCalendarProvider(env.GOOGLE_OAUTH_CLIENT_ID, env.GOOGLE_OAUTH_CLIENT_SECRET);
}

/**
 * OAuth `state`, signed and bound to the tenant.
 *
 * Two distinct attacks are in scope, and the nonce alone stops only the first:
 *
 *   1. **CSRF** — an attacker walks a victim through *their* consent flow so the
 *      victim's tenant ends up connected to the attacker's calendar. The nonce is
 *      echoed in an httpOnly cookie and compared on return, so a state the
 *      victim's browser never issued is rejected.
 *
 *   2. **Cross-tenant grafting** — a user who legitimately starts the flow for
 *      tenant A tampers with the return so the connection lands on tenant B. The
 *      tenant id is inside the signed payload, so it cannot be edited, and the
 *      callback additionally checks it against the session's own tenant.
 *
 * Signed with the service-role key rather than a dedicated secret: it is already
 * required, already server-only, and rotating it correctly invalidates in-flight
 * OAuth attempts. A separate secret would be one more thing to configure for no
 * additional protection.
 */
function stateSecret(): string {
  return serverEnv().SUPABASE_SERVICE_ROLE_KEY;
}

export interface OAuthState {
  nonce: string;
  tenantId: string;
  issuedAt: number;
}

export function issueState(tenantId: string): { cookieValue: string; stateParam: string } {
  const payload: OAuthState = {
    nonce: randomBytes(16).toString('hex'),
    tenantId,
    issuedAt: Date.now(),
  };

  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', stateSecret()).update(encoded).digest('base64url');
  const signed = `${encoded}.${signature}`;

  // Same value in both places: the cookie proves this browser started the flow,
  // the query param carries it through Google.
  return { cookieValue: signed, stateParam: signed };
}

export type StateVerification =
  | { valid: true; state: OAuthState }
  | { valid: false; reason: 'missing' | 'mismatch' | 'malformed' | 'expired' };

export function verifyState(
  stateParam: string | null,
  cookieValue: string | undefined,
): StateVerification {
  if (!stateParam || !cookieValue) return { valid: false, reason: 'missing' };

  /*
   * Constant-time compare of the two copies. Not strictly necessary — an
   * attacker who can read the cookie has already won — but the cost is nil and
   * it keeps every secret comparison in the codebase uniform.
   */
  const a = Buffer.from(stateParam);
  const b = Buffer.from(cookieValue);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: 'mismatch' };
  }

  const [encoded, signature] = stateParam.split('.');
  if (!encoded || !signature) return { valid: false, reason: 'malformed' };

  const expected = createHmac('sha256', stateSecret()).update(encoded).digest('base64url');
  const expectedBuf = Buffer.from(expected);
  const providedBuf = Buffer.from(signature);
  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return { valid: false, reason: 'malformed' };
  }

  let state: OAuthState;
  try {
    state = JSON.parse(Buffer.from(encoded, 'base64url').toString()) as OAuthState;
  } catch {
    return { valid: false, reason: 'malformed' };
  }

  if (typeof state.tenantId !== 'string' || typeof state.issuedAt !== 'number') {
    return { valid: false, reason: 'malformed' };
  }

  if (Date.now() - state.issuedAt > OAUTH_STATE_TTL_SECONDS * 1000) {
    return { valid: false, reason: 'expired' };
  }

  return { valid: true, state };
}

/** Single place that builds the settings-page return URL, so copy stays consistent. */
export function calendarSettingsUrl(
  outcome: 'connected' | 'error',
  detail?: string,
): '/settings/calendar' {
  const params = new URLSearchParams({ calendar: outcome });
  if (detail) params.set('detail', detail);
  return `/settings/calendar?${params.toString()}` as '/settings/calendar';
}
