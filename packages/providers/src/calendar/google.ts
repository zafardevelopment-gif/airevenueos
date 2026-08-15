import type {
  CalendarProvider,
  CalendarAuthorisationUrlRequest,
  CalendarTokens,
  CalendarAccount,
  CalendarEventInput,
  CalendarEvent,
} from './types';
import { CalendarProviderError } from './types';

const AUTH_BASE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3';
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

/**
 * Scopes requested.
 *
 * `calendar.events` rather than the full `calendar` scope: we create, update and
 * delete events, and we never need to read or modify calendar settings, ACLs, or
 * other people's events. The narrower scope is also materially easier to get
 * through Google's OAuth verification, which is a real schedule risk on the
 * broader one.
 */
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
] as const;

/**
 * Google Calendar adapter.
 *
 * Uses the REST API over `fetch` rather than `googleapis` — the official client
 * pulls in a large dependency tree and its own auth state machine, and the four
 * calls we make (token exchange, refresh, events.insert/patch/delete) are
 * straightforward. Keeping it as plain HTTP also means the worker and the web app
 * share one code path with no ambient global auth object.
 *
 * Two Google-specific behaviours drive the shape of this file:
 *
 *   1. **A refresh token is issued only on first consent.** A second
 *      authorisation of the same account returns an access token with no refresh
 *      token, leaving nothing to persist. `authorisationUrl` therefore sends
 *      `prompt=consent` on reconnect, and `exchangeCode` treats a missing
 *      refresh token as an error rather than storing half a connection.
 *
 *   2. **Refresh tokens expire silently.** Revocation, a password change, or six
 *      months of disuse all produce `invalid_grant` on refresh. That is mapped to
 *      `reauth_required` so the caller stops retrying and asks the admin to
 *      reconnect, instead of failing every meeting forever.
 */
export class GoogleCalendarProvider implements CalendarProvider {
  readonly name = 'google' as const;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {
    if (!this.clientId || !this.clientSecret) {
      throw new CalendarProviderError(
        'Google OAuth client id and secret are required.',
        'not_configured',
        this.name,
        false,
      );
    }
  }

  authorisationUrl(request: CalendarAuthorisationUrlRequest): string {
    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: request.redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      state: request.state,
      // Required for a refresh token at all — without it Google issues an
      // access token only, and the worker has nothing to reconnect with.
      access_type: 'offline',
      include_granted_scopes: 'true',
    });

    if (request.forceConsent) params.set('prompt', 'consent');
    if (request.loginHint) params.set('login_hint', request.loginHint);

    return `${AUTH_BASE}?${params.toString()}`;
  }

  async exchangeCode(code: string, redirectUri: string): Promise<CalendarTokens> {
    const tokens = await this.tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
    });

    if (!tokens.refreshToken) {
      /*
       * Almost always means this account has authorised us before and consent
       * was not re-prompted. Storing the connection anyway would produce one
       * that works for an hour and then fails permanently, which is far worse
       * than failing here.
       */
      throw new CalendarProviderError(
        'Google did not return a refresh token. Remove this app from your Google account permissions, then connect again.',
        'reauth_required',
        this.name,
        false,
      );
    }

    return tokens;
  }

  async refreshAccessToken(refreshToken: string): Promise<CalendarTokens> {
    return this.tokenRequest({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
  }

  private async tokenRequest(fields: Record<string, string>): Promise<CalendarTokens> {
    const body = new URLSearchParams({
      ...fields,
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });

    let response: Response;
    try {
      response = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (cause) {
      throw new CalendarProviderError(
        `Could not reach Google: ${cause instanceof Error ? cause.message : 'network error'}`,
        'server_error',
        this.name,
        true,
      );
    }

    const text = await response.text();
    const parsed = safeJson(text) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    } | null;

    if (!response.ok) {
      /*
       * `invalid_grant` is the important one: the refresh token is dead and
       * retrying cannot help. Everything else on a 4xx is a configuration
       * problem (wrong redirect uri, wrong client secret) which is also not
       * retryable, but is fixed by a human editing settings rather than by the
       * customer reconnecting.
       */
      const isDeadGrant = parsed?.error === 'invalid_grant';
      throw new CalendarProviderError(
        isDeadGrant
          ? 'Google no longer accepts this calendar connection. Reconnect the account to continue syncing.'
          : (parsed?.error_description ?? parsed?.error ?? `Google returned ${response.status}.`),
        isDeadGrant ? 'reauth_required' : mapStatusToKind(response.status),
        this.name,
        !isDeadGrant && (response.status === 429 || response.status >= 500),
      );
    }

    if (!parsed?.access_token || typeof parsed.expires_in !== 'number') {
      throw new CalendarProviderError(
        'Google returned a token response with no access token.',
        'server_error',
        this.name,
        true,
      );
    }

    return {
      accessToken: parsed.access_token,
      ...(parsed.refresh_token ? { refreshToken: parsed.refresh_token } : {}),
      /*
       * 60-second safety margin. A token that expires between our check and
       * Google receiving the request produces a 401 the sync job would treat as
       * a hard failure, so it is cheaper to consider it expired slightly early.
       */
      expiresAt: new Date(Date.now() + (parsed.expires_in - 60) * 1000),
      grantedScopes: parsed.scope ? parsed.scope.split(' ') : [],
    };
  }

  async getAccount(accessToken: string): Promise<CalendarAccount> {
    const data = await this.apiRequest<{ email?: string }>(accessToken, USERINFO_URL, {
      method: 'GET',
    });
    if (!data.email) {
      throw new CalendarProviderError(
        'Google did not report which account authorised the connection.',
        'server_error',
        this.name,
        true,
      );
    }
    return { email: data.email };
  }

  async createEvent(
    accessToken: string,
    calendarId: string,
    event: CalendarEventInput,
  ): Promise<CalendarEvent> {
    const params = new URLSearchParams({ sendUpdates: 'all' });
    // Asking Google to create the Meet link requires opting into conference data.
    if (event.createConferenceLink) params.set('conferenceDataVersion', '1');

    const created = await this.apiRequest<GoogleEvent>(
      accessToken,
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      { method: 'POST', body: toGoogleEvent(event) },
    );

    return fromGoogleEvent(created, this.name);
  }

  async updateEvent(
    accessToken: string,
    calendarId: string,
    externalEventId: string,
    event: CalendarEventInput,
  ): Promise<CalendarEvent> {
    const updated = await this.apiRequest<GoogleEvent>(
      accessToken,
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(externalEventId)}?sendUpdates=all`,
      { method: 'PATCH', body: toGoogleEvent(event) },
    );

    return fromGoogleEvent(updated, this.name);
  }

  async deleteEvent(
    accessToken: string,
    calendarId: string,
    externalEventId: string,
  ): Promise<void> {
    try {
      await this.apiRequest(
        accessToken,
        `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(externalEventId)}?sendUpdates=all`,
        { method: 'DELETE' },
      );
    } catch (cause) {
      /*
       * Already gone is the desired end state. Treating 404/410 as success keeps
       * cancellation idempotent — otherwise a retried cancellation fails
       * forever on a meeting that was correctly removed the first time.
       */
      if (cause instanceof CalendarProviderError && cause.kind === 'not_found') return;
      throw cause;
    }
  }

  async revokeToken(refreshToken: string): Promise<void> {
    try {
      await fetch(REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      /*
       * Deliberately swallowed. Revocation is best-effort: the user asked to
       * disconnect, and failing to delete our own row because Google was
       * briefly unreachable would leave them connected against their wishes.
       * The local row and the vault secret are removed regardless.
       */
    }
  }

  private async apiRequest<T>(
    accessToken: string,
    url: string,
    init: { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown },
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (cause) {
      throw new CalendarProviderError(
        `Could not reach Google Calendar: ${cause instanceof Error ? cause.message : 'network error'}`,
        'server_error',
        this.name,
        true,
      );
    }

    const text = await response.text();
    const parsed: unknown = text ? safeJson(text) : {};

    if (!response.ok) {
      throw new CalendarProviderError(
        googleErrorMessage(parsed) ?? `Google Calendar returned ${response.status}.`,
        mapStatusToKind(response.status),
        this.name,
        response.status === 429 || response.status >= 500,
      );
    }

    return (parsed ?? {}) as T;
  }
}

interface GoogleEvent {
  id?: string;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
}

function toGoogleEvent(event: CalendarEventInput): Record<string, unknown> {
  return {
    summary: event.title,
    ...(event.description ? { description: event.description } : {}),
    start: { dateTime: event.startsAt.toISOString(), timeZone: event.timeZone },
    end: { dateTime: event.endsAt.toISOString(), timeZone: event.timeZone },
    ...(event.attendeeEmails?.length
      ? { attendees: event.attendeeEmails.map((email) => ({ email })) }
      : {}),
    ...(event.createConferenceLink
      ? {
          conferenceData: {
            createRequest: {
              // Google requires a caller-supplied request id and dedupes on it,
              // so a retried create reuses the same Meet link rather than
              // minting a second one.
              requestId: event.idempotencyKey ?? crypto.randomUUID(),
              conferenceSolutionKey: { type: 'hangoutsMeet' },
            },
          },
        }
      : {}),
    ...(event.idempotencyKey
      ? { extendedProperties: { private: { arvoMeetingId: event.idempotencyKey } } }
      : {}),
  };
}

function fromGoogleEvent(event: GoogleEvent, provider: string): CalendarEvent {
  if (!event.id) {
    throw new CalendarProviderError(
      'Google Calendar accepted the event but returned no id.',
      'server_error',
      provider,
      true,
    );
  }

  const conferenceUri = event.conferenceData?.entryPoints?.find(
    (entry) => entry.entryPointType === 'video',
  )?.uri;

  return {
    externalEventId: event.id,
    ...(event.hangoutLink ?? conferenceUri
      ? { meetingUrl: event.hangoutLink ?? (conferenceUri as string) }
      : {}),
    ...(event.htmlLink ? { htmlLink: event.htmlLink } : {}),
  };
}

function mapStatusToKind(status: number): CalendarProviderError['kind'] {
  if (status === 401) return 'auth';
  if (status === 403) return 'auth';
  if (status === 404 || status === 410) return 'not_found';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server_error';
  return 'invalid_request';
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Google nests its human-readable reason at `error.message`. */
function googleErrorMessage(parsed: unknown): string | null {
  if (typeof parsed !== 'object' || parsed === null) return null;
  const error = (parsed as { error?: { message?: unknown } | string }).error;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && typeof error.message === 'string') {
    return error.message;
  }
  return null;
}
