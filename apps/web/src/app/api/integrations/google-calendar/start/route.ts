import { NextResponse } from 'next/server';
import { requireCapability } from '@/lib/auth';
import {
  googleCalendar,
  googleCalendarRedirectUri,
  issueState,
  calendarSettingsUrl,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_SECONDS,
} from '@/lib/google-calendar';

/**
 * OAuth leg 1 — send the admin to Google's consent screen.
 *
 * A GET route rather than a server action because the response must be a
 * cross-origin redirect that also sets a cookie. A server action can return a
 * URL for the client to navigate to, but then the state cookie and the redirect
 * are two steps that can interleave; doing both in one response makes the CSRF
 * binding atomic.
 *
 * `requireCapability` redirects a user without `calendar.manage` before any
 * cookie is set, so an under-privileged user cannot even start the flow.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const session = await requireCapability('calendar.manage');

  const provider = googleCalendar();
  if (!provider) {
    return NextResponse.redirect(
      new URL(calendarSettingsUrl('error', 'not_configured'), request.url),
    );
  }

  const { cookieValue, stateParam } = issueState(session.tenantId);

  /*
   * `reconnect=1` forces Google's consent screen. Without it, an account that has
   * authorised us before returns an access token and NO refresh token, which
   * leaves nothing to persist — see the note in the adapter. The settings page
   * sets this flag whenever a connection already exists.
   */
  const reconnect = new URL(request.url).searchParams.get('reconnect') === '1';

  const authorisationUrl = provider.authorisationUrl({
    redirectUri: googleCalendarRedirectUri(),
    state: stateParam,
    ...(reconnect ? { forceConsent: true } : {}),
  });

  const response = NextResponse.redirect(authorisationUrl);

  response.cookies.set(OAUTH_STATE_COOKIE, cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production', // eslint-disable-line no-restricted-properties
    /*
     * `lax`, not `strict`: the cookie must survive Google's top-level redirect
     * back to us. `strict` would withhold it on that cross-site navigation and
     * every callback would fail state verification.
     */
    sameSite: 'lax',
    path: '/api/integrations/google-calendar',
    maxAge: OAUTH_STATE_TTL_SECONDS,
  });

  return response;
}
