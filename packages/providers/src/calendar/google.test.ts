import { describe, it, expect, vi, afterEach } from 'vitest';
import { GoogleCalendarProvider } from './google';
import { CalendarProviderError } from './types';

const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const CLIENT_SECRET = 'test-client-secret';
const REDIRECT = 'https://app.example.com/api/integrations/google-calendar/callback';

function provider(): GoogleCalendarProvider {
  return new GoogleCalendarProvider(CLIENT_ID, CLIENT_SECRET);
}

type FetchMock = ReturnType<typeof mockFetch>;

function mockFetch(...responses: { status?: number; body?: unknown }[]) {
  let call = 0;
  const fn = vi.fn(async (_url: string, _init: RequestInit) => {
    const response = responses[Math.min(call, responses.length - 1)] ?? { body: {} };
    call += 1;
    // `null` rather than `''` — the Response constructor rejects any body on a
    // 204, which is exactly what Google returns from events.delete.
    return new Response(response.body === undefined ? null : JSON.stringify(response.body), {
      status: response.status ?? 200,
    });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

function requestAt(fetchMock: FetchMock, index: number) {
  const call = fetchMock.mock.calls[index];
  if (!call) throw new Error(`expected a request at index ${index}, but none was made`);
  const [url, init] = call;
  return {
    url,
    init,
    json: typeof init.body === 'string' && init.body.startsWith('{')
      ? (JSON.parse(init.body) as Record<string, unknown>)
      : {},
    form: typeof init.body === 'string' ? new URLSearchParams(init.body) : new URLSearchParams(),
  };
}

const tokenBody = {
  access_token: 'ya29.access',
  refresh_token: '1//refresh',
  expires_in: 3600,
  scope:
    'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email',
};

const eventInput = {
  title: 'Demo — Acme Realty',
  startsAt: new Date('2026-09-01T10:00:00.000Z'),
  endsAt: new Date('2026-09-01T10:30:00.000Z'),
  timeZone: 'Asia/Kolkata',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('construction', () => {
  it('refuses to construct without credentials', () => {
    expect(() => new GoogleCalendarProvider('', '')).toThrow(CalendarProviderError);
  });
});

describe('authorisationUrl', () => {
  it('requests offline access, without which no refresh token is ever issued', () => {
    const url = new URL(provider().authorisationUrl({ redirectUri: REDIRECT, state: 'abc' }));
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('state')).toBe('abc');
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
  });

  it('requests only the narrow events scope, not full calendar access', () => {
    const url = new URL(provider().authorisationUrl({ redirectUri: REDIRECT, state: 'abc' }));
    const scopes = (url.searchParams.get('scope') ?? '').split(' ');
    expect(scopes).toContain('https://www.googleapis.com/auth/calendar.events');
    expect(scopes).not.toContain('https://www.googleapis.com/auth/calendar');
  });

  it('re-prompts consent when reconnecting, so a refresh token is reissued', () => {
    const plain = new URL(provider().authorisationUrl({ redirectUri: REDIRECT, state: 'a' }));
    expect(plain.searchParams.get('prompt')).toBeNull();

    const forced = new URL(
      provider().authorisationUrl({ redirectUri: REDIRECT, state: 'a', forceConsent: true }),
    );
    expect(forced.searchParams.get('prompt')).toBe('consent');
  });
});

describe('exchangeCode', () => {
  it('returns tokens with an expiry shortened by a safety margin', async () => {
    mockFetch({ body: tokenBody });

    const before = Date.now();
    const tokens = await provider().exchangeCode('code-123', REDIRECT);

    expect(tokens.refreshToken).toBe('1//refresh');
    expect(tokens.accessToken).toBe('ya29.access');
    expect(tokens.grantedScopes).toHaveLength(2);
    // 3600s minus the 60s margin, so strictly less than a full hour out.
    expect(tokens.expiresAt.getTime()).toBeLessThan(before + 3600_000);
    expect(tokens.expiresAt.getTime()).toBeGreaterThan(before + 3500_000);
  });

  it('sends the client secret in the body, not a header', async () => {
    const fetchMock = mockFetch({ body: tokenBody });

    await provider().exchangeCode('code-123', REDIRECT);

    const { url, form } = requestAt(fetchMock, 0);
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe('code-123');
    expect(form.get('client_secret')).toBe(CLIENT_SECRET);
  });

  /**
   * The single most likely failure in production: an account that has authorised
   * before gets an access token with no refresh token. Storing that produces a
   * connection which works for an hour and then dies permanently.
   */
  it('refuses a response with no refresh token rather than storing half a connection', async () => {
    mockFetch({ body: { access_token: 'ya29.x', expires_in: 3600, scope: 'x' } });

    await expect(provider().exchangeCode('code', REDIRECT)).rejects.toMatchObject({
      kind: 'reauth_required',
      retryable: false,
    });
  });

  it('surfaces Google’s own error description', async () => {
    mockFetch({
      status: 400,
      body: { error: 'redirect_uri_mismatch', error_description: 'Redirect URI mismatch' },
    });

    await expect(provider().exchangeCode('code', REDIRECT)).rejects.toThrow(/Redirect URI mismatch/);
  });
});

describe('refreshAccessToken', () => {
  it('mints an access token without needing a new refresh token', async () => {
    mockFetch({ body: { access_token: 'ya29.new', expires_in: 3600, scope: 'x' } });

    const tokens = await provider().refreshAccessToken('1//refresh');

    expect(tokens.accessToken).toBe('ya29.new');
    expect(tokens.refreshToken).toBeUndefined();
  });

  /**
   * `invalid_grant` means revoked, password-changed, or six months idle. Retrying
   * can never fix it, so it must not be classified as retryable — otherwise the
   * job queue burns through retries on every meeting, forever.
   */
  it('classifies a dead refresh token as reauth_required and not retryable', async () => {
    mockFetch({ status: 400, body: { error: 'invalid_grant' } });

    await expect(provider().refreshAccessToken('1//dead')).rejects.toMatchObject({
      kind: 'reauth_required',
      retryable: false,
    });
  });

  it('classifies 5xx as retryable', async () => {
    mockFetch({ status: 503, body: {} });

    await expect(provider().refreshAccessToken('1//r')).rejects.toMatchObject({
      kind: 'server_error',
      retryable: true,
    });
  });

  it('reports a network failure as retryable rather than crashing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ETIMEDOUT');
      }),
    );

    await expect(provider().refreshAccessToken('1//r')).rejects.toMatchObject({
      kind: 'server_error',
      retryable: true,
    });
  });
});

describe('createEvent', () => {
  it('sends start and end with an explicit time zone', async () => {
    const fetchMock = mockFetch({ body: { id: 'evt_1', htmlLink: 'https://cal/evt_1' } });

    const created = await provider().createEvent('ya29.x', 'primary', eventInput);

    const { url, json, init } = requestAt(fetchMock, 0);
    expect(init.method).toBe('POST');
    expect(url).toContain('/calendars/primary/events');
    expect(json['start']).toEqual({
      dateTime: '2026-09-01T10:00:00.000Z',
      timeZone: 'Asia/Kolkata',
    });
    expect(created.externalEventId).toBe('evt_1');
  });

  it('notifies attendees, since a calendar entry nobody was told about is useless', async () => {
    const fetchMock = mockFetch({ body: { id: 'evt_1' } });

    await provider().createEvent('ya29.x', 'primary', {
      ...eventInput,
      attendeeEmails: ['lead@example.com'],
    });

    const { url, json } = requestAt(fetchMock, 0);
    expect(url).toContain('sendUpdates=all');
    expect(json['attendees']).toEqual([{ email: 'lead@example.com' }]);
  });

  it('opts into conference data only when a link is wanted', async () => {
    const fetchMock = mockFetch({
      body: {
        id: 'evt_1',
        conferenceData: {
          entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }],
        },
      },
    });

    const created = await provider().createEvent('ya29.x', 'primary', {
      ...eventInput,
      createConferenceLink: true,
      idempotencyKey: 'meeting-uuid',
    });

    const { url, json } = requestAt(fetchMock, 0);
    expect(url).toContain('conferenceDataVersion=1');
    expect(created.meetingUrl).toBe('https://meet.google.com/abc-defg-hij');
    // Google dedupes on requestId, so a retry reuses the same Meet link.
    expect(json['conferenceData']).toMatchObject({
      createRequest: { requestId: 'meeting-uuid' },
    });
  });

  it('records our meeting id on the event so a duplicate can be detected later', async () => {
    const fetchMock = mockFetch({ body: { id: 'evt_1' } });

    await provider().createEvent('ya29.x', 'primary', {
      ...eventInput,
      idempotencyKey: 'meeting-uuid',
    });

    const { json } = requestAt(fetchMock, 0);
    expect(json['extendedProperties']).toEqual({ private: { arvoMeetingId: 'meeting-uuid' } });
  });

  it('treats a 200 with no event id as a server error', async () => {
    mockFetch({ body: { htmlLink: 'https://cal/x' } });

    await expect(provider().createEvent('ya29.x', 'primary', eventInput)).rejects.toThrow(
      /returned no id/,
    );
  });

  it('classifies a revoked-scope 403 as an auth failure', async () => {
    mockFetch({ status: 403, body: { error: { message: 'Request had insufficient scopes' } } });

    await expect(provider().createEvent('ya29.x', 'primary', eventInput)).rejects.toMatchObject({
      kind: 'auth',
      retryable: false,
    });
  });
});

describe('updateEvent', () => {
  it('patches rather than replaces, so fields we do not send survive', async () => {
    const fetchMock = mockFetch({ body: { id: 'evt_1' } });

    await provider().updateEvent('ya29.x', 'primary', 'evt_1', eventInput);

    const { init, url } = requestAt(fetchMock, 0);
    expect(init.method).toBe('PATCH');
    expect(url).toContain('/events/evt_1');
  });
});

describe('deleteEvent', () => {
  it('deletes and notifies attendees', async () => {
    const fetchMock = mockFetch({ status: 204 });

    await provider().deleteEvent('ya29.x', 'primary', 'evt_1');

    const { init, url } = requestAt(fetchMock, 0);
    expect(init.method).toBe('DELETE');
    expect(url).toContain('sendUpdates=all');
  });

  /** Cancellation must be idempotent — a retry of a successful delete is success. */
  it('treats an already-deleted event as success', async () => {
    mockFetch({ status: 410, body: { error: { message: 'Resource has been deleted' } } });

    await expect(provider().deleteEvent('ya29.x', 'primary', 'evt_1')).resolves.toBeUndefined();
  });

  it('still raises a real failure', async () => {
    mockFetch({ status: 500, body: {} });

    await expect(provider().deleteEvent('ya29.x', 'primary', 'evt_1')).rejects.toMatchObject({
      kind: 'server_error',
    });
  });
});

describe('revokeToken', () => {
  /**
   * Disconnect must succeed locally even if Google is unreachable — otherwise the
   * user asked to disconnect and stays connected because of someone else's outage.
   */
  it('never throws, so a disconnect is never blocked by Google being down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );

    await expect(provider().revokeToken('1//refresh')).resolves.toBeUndefined();
  });
});
