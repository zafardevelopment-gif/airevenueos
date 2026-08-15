/**
 * Calendar provider interface.
 *
 * Modelled on the two-legged shape every calendar OAuth integration has: an
 * authorisation leg that runs once, in a browser, and a data leg that runs
 * repeatedly, in a worker, holding only a refresh token.
 *
 * Access tokens are deliberately **not** part of the persisted state. Every
 * data-leg method takes an access token the caller has just minted, because
 * storing an hour-long credential buys nothing when `refreshAccessToken` is a
 * single HTTP call the caller is already making.
 */

export interface CalendarAuthorisationUrlRequest {
  redirectUri: string;
  /** Opaque CSRF value the caller must verify on return. */
  state: string;
  /**
   * Forces the consent screen even for an already-authorised account. Needed
   * when reconnecting, because Google only returns a refresh token on the
   * first consent unless consent is re-prompted — a silent re-auth yields an
   * access token with nothing to persist.
   */
  forceConsent?: boolean;
  /** Pre-fills the account chooser when reconnecting a known account. */
  loginHint?: string;
}

export interface CalendarTokens {
  /** Absent when the provider declines to re-issue one. Treat that as an error. */
  refreshToken?: string;
  accessToken: string;
  expiresAt: Date;
  /** Scopes actually granted, which can be narrower than those requested. */
  grantedScopes: readonly string[];
}

export interface CalendarAccount {
  email: string;
}

export interface CalendarEventInput {
  title: string;
  description?: string;
  startsAt: Date;
  endsAt: Date;
  /** IANA zone, e.g. 'Asia/Kolkata'. */
  timeZone: string;
  attendeeEmails?: readonly string[];
  /** Ask the provider to attach a video conference link to the event. */
  createConferenceLink?: boolean;
  /**
   * Caller-side identifier echoed into the provider's event.
   *
   * This is what makes retries safe: on a create that may already have
   * happened, the caller can find the existing event by this key instead of
   * producing a duplicate.
   */
  idempotencyKey?: string;
}

export interface CalendarEvent {
  externalEventId: string;
  /** Video conference URL, when the provider created one. */
  meetingUrl?: string;
  /** Link to the event in the provider's own UI. */
  htmlLink?: string;
}

export interface CalendarProvider {
  readonly name: 'google' | 'outlook';

  /** Authorisation leg — runs once, in the browser. */
  authorisationUrl(request: CalendarAuthorisationUrlRequest): string;
  exchangeCode(code: string, redirectUri: string): Promise<CalendarTokens>;

  /** Data leg — runs repeatedly, in a worker. */
  refreshAccessToken(refreshToken: string): Promise<CalendarTokens>;
  getAccount(accessToken: string): Promise<CalendarAccount>;

  createEvent(
    accessToken: string,
    calendarId: string,
    event: CalendarEventInput,
  ): Promise<CalendarEvent>;

  updateEvent(
    accessToken: string,
    calendarId: string,
    externalEventId: string,
    event: CalendarEventInput,
  ): Promise<CalendarEvent>;

  deleteEvent(accessToken: string, calendarId: string, externalEventId: string): Promise<void>;

  /** Revokes the refresh token at the provider, so disconnecting really disconnects. */
  revokeToken(refreshToken: string): Promise<void>;
}

export class CalendarProviderError extends Error {
  constructor(
    message: string,
    /**
     * `reauth_required` is the one the caller must treat specially: the stored
     * refresh token is dead (revoked, password changed, or 6 months idle) and no
     * amount of retrying will fix it. The connection must be marked `error` and
     * the admin told to reconnect.
     */
    readonly kind:
      | 'auth'
      | 'reauth_required'
      | 'invalid_request'
      | 'not_found'
      | 'rate_limit'
      | 'server_error'
      | 'not_configured',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'CalendarProviderError';
  }
}
