import { createHmac } from 'node:crypto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { RazorpayPaymentsProvider } from './razorpay';
import { PaymentsProviderError } from './types';

const KEY_ID = 'rzp_test_key';
const KEY_SECRET = 'rzp_test_secret';

function provider(): RazorpayPaymentsProvider {
  return new RazorpayPaymentsProvider(KEY_ID, KEY_SECRET);
}

type FetchMock = ReturnType<typeof mockFetch>;

function mockFetch(response: { status?: number; body?: unknown }) {
  const fn = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(response.body === undefined ? '' : JSON.stringify(response.body), {
        status: response.status ?? 200,
      }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

/**
 * Reads the first outbound request the adapter made.
 *
 * A helper rather than inline indexing because `noUncheckedIndexedAccess` makes
 * every `mock.calls[0]?.[1]` access a widening cast, and casting in twenty
 * places hides the one assertion that actually matters: that a call happened at
 * all.
 */
function firstRequest(fetchMock: FetchMock): {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
  headers: Record<string, string>;
} {
  const call = fetchMock.mock.calls[0];
  if (!call) throw new Error('expected the adapter to make a request, but it made none');

  const [url, init] = call;
  return {
    url,
    init,
    body: typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {},
    headers: (init.headers ?? {}) as Record<string, string>,
  };
}

const baseCheckout = {
  tenantId: '11111111-1111-1111-1111-111111111111',
  planId: '22222222-2222-2222-2222-222222222222',
  providerPlanId: 'plan_ABC123',
  billingCycle: 'monthly' as const,
  successUrl: 'https://app.example.com/billing?checkout=success',
  cancelUrl: 'https://app.example.com/billing?checkout=cancelled',
  customerEmail: 'owner@example.com',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('construction', () => {
  it('refuses to construct without credentials', () => {
    expect(() => new RazorpayPaymentsProvider('', '')).toThrow(PaymentsProviderError);
  });
});

describe('createCheckoutSession', () => {
  it('returns the hosted authorisation URL Razorpay generates', async () => {
    mockFetch({ body: { id: 'sub_XYZ', short_url: 'https://rzp.io/i/abc' } });

    const result = await provider().createCheckoutSession(baseCheckout);

    expect(result).toEqual({ sessionId: 'sub_XYZ', checkoutUrl: 'https://rzp.io/i/abc' });
  });

  it('sends both identifiers as notes so a provider id can be traced back to a tenant', async () => {
    const fetchMock = mockFetch({ body: { id: 'sub_XYZ', short_url: 'https://rzp.io/i/abc' } });

    await provider().createCheckoutSession(baseCheckout);

    const { body } = firstRequest(fetchMock);
    expect(body['notes']).toMatchObject({
      tenant_id: baseCheckout.tenantId,
      plan_id: baseCheckout.planId,
    });
    expect(body['plan_id']).toBe('plan_ABC123');
    expect(body['customer_notify']).toBe(1);
  });

  it('authenticates with HTTP Basic', async () => {
    const fetchMock = mockFetch({ body: { id: 'sub_1', short_url: 'https://rzp.io/i/x' } });

    await provider().createCheckoutSession(baseCheckout);

    const { headers } = firstRequest(fetchMock);
    const expected = `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64')}`;
    expect(headers['Authorization']).toBe(expected);
  });

  it('rejects a plan id that is not a Razorpay plan without calling the API', async () => {
    const fetchMock = mockFetch({ body: {} });

    await expect(
      provider().createCheckoutSession({ ...baseCheckout, providerPlanId: 'price_stripe_thing' }),
    ).rejects.toThrow(/not a Razorpay plan id/);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  /**
   * The trial case is the one most likely to produce a double charge, so it is
   * tested from both directions.
   */
  it('defers billing to the end of an unexpired trial', async () => {
    const fetchMock = mockFetch({ body: { id: 'sub_1', short_url: 'https://rzp.io/i/x' } });
    const trialEnd = new Date(Date.now() + 7 * 24 * 3600 * 1000);

    await provider().createCheckoutSession({ ...baseCheckout, billingStartsAt: trialEnd });

    const { body } = firstRequest(fetchMock);
    expect(body['start_at']).toBe(Math.floor(trialEnd.getTime() / 1000));
  });

  it('omits a start date that has already passed, because Razorpay rejects it', async () => {
    const fetchMock = mockFetch({ body: { id: 'sub_1', short_url: 'https://rzp.io/i/x' } });

    await provider().createCheckoutSession({
      ...baseCheckout,
      billingStartsAt: new Date(Date.now() - 60_000),
    });

    const { body } = firstRequest(fetchMock);
    expect(body['start_at']).toBeUndefined();
  });

  it('treats a 200 with no authorisation URL as a server error, not a success', async () => {
    mockFetch({ body: { id: 'sub_1' } });

    await expect(provider().createCheckoutSession(baseCheckout)).rejects.toThrow(
      /no id or authorisation URL/,
    );
  });

  it('surfaces Razorpay’s own error description', async () => {
    mockFetch({
      status: 400,
      body: { error: { description: 'The plan id provided does not exist' } },
    });

    await expect(provider().createCheckoutSession(baseCheckout)).rejects.toThrow(
      /plan id provided does not exist/,
    );
  });

  it('classifies 401 as auth and non-retryable', async () => {
    mockFetch({ status: 401, body: { error: { description: 'Bad key' } } });

    await expect(provider().createCheckoutSession(baseCheckout)).rejects.toMatchObject({
      kind: 'auth',
      retryable: false,
    });
  });

  it('classifies 429 and 5xx as retryable', async () => {
    mockFetch({ status: 429, body: {} });
    await expect(provider().createCheckoutSession(baseCheckout)).rejects.toMatchObject({
      kind: 'rate_limit',
      retryable: true,
    });

    mockFetch({ status: 503, body: {} });
    await expect(provider().createCheckoutSession(baseCheckout)).rejects.toMatchObject({
      kind: 'server_error',
      retryable: true,
    });
  });

  it('reports a network failure as retryable rather than crashing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNRESET');
      }),
    );

    await expect(provider().createCheckoutSession(baseCheckout)).rejects.toMatchObject({
      kind: 'server_error',
      retryable: true,
    });
  });
});

describe('changeSubscriptionPlan', () => {
  it('switches immediately for an upgrade', async () => {
    const fetchMock = mockFetch({ body: { id: 'sub_1' } });

    await provider().changeSubscriptionPlan({
      providerSubscriptionId: 'sub_1',
      providerPlanId: 'plan_BIG',
      when: 'immediate',
    });

    const { url, init, body } = firstRequest(fetchMock);
    expect(url).toContain('/subscriptions/sub_1');
    expect(init.method).toBe('PATCH');
    expect(body['schedule_change_at']).toBe('now');
    expect(body['plan_id']).toBe('plan_BIG');
  });

  it('defers to cycle end for a downgrade, so nothing paid for is taken away', async () => {
    const fetchMock = mockFetch({ body: { id: 'sub_1' } });

    await provider().changeSubscriptionPlan({
      providerSubscriptionId: 'sub_1',
      providerPlanId: 'plan_SMALL',
      when: 'cycle_end',
    });

    const { body } = firstRequest(fetchMock);
    expect(body['schedule_change_at']).toBe('cycle_end');
  });

  it('notifies the customer, as pre-debit rules require', async () => {
    const fetchMock = mockFetch({ body: {} });

    await provider().changeSubscriptionPlan({
      providerSubscriptionId: 'sub_1',
      providerPlanId: 'plan_X',
      when: 'immediate',
    });

    const { body } = firstRequest(fetchMock);
    expect(body['customer_notify']).toBe(1);
  });
});

describe('cancelSubscription', () => {
  it('honours the paid period by default', async () => {
    const fetchMock = mockFetch({ body: {} });

    await provider().cancelSubscription('sub_1');

    const { url, body } = firstRequest(fetchMock);
    expect(url).toContain('/subscriptions/sub_1/cancel');
    expect(body).toEqual({ cancel_at_cycle_end: 1 });
  });

  it('cancels immediately only when explicitly asked', async () => {
    const fetchMock = mockFetch({ body: {} });

    await provider().cancelSubscription('sub_1', { atCycleEnd: false });

    const { body } = firstRequest(fetchMock);
    expect(body['cancel_at_cycle_end']).toBe(0);
  });
});

describe('verifyWebhookSignature', () => {
  const rawBody = JSON.stringify({ event: 'subscription.charged' });

  it('accepts a correctly signed payload', () => {
    const signature = createHmac('sha256', KEY_SECRET).update(rawBody).digest('hex');
    expect(provider().verifyWebhookSignature(rawBody, signature)).toBe(true);
  });

  it('rejects a tampered body', () => {
    const signature = createHmac('sha256', KEY_SECRET).update(rawBody).digest('hex');
    expect(provider().verifyWebhookSignature(`${rawBody} `, signature)).toBe(false);
  });

  it('rejects a missing signature rather than defaulting to trust', () => {
    expect(provider().verifyWebhookSignature(rawBody, null)).toBe(false);
  });

  it('rejects a signature of the wrong length without throwing', () => {
    expect(provider().verifyWebhookSignature(rawBody, 'abcd')).toBe(false);
  });
});

describe('parseWebhookEvent', () => {
  function payload(event: string, entity: Record<string, unknown> = {}) {
    return {
      event,
      created_at: 1_760_000_000,
      payload: { subscription: { entity: { id: 'sub_1', ...entity } } },
    };
  }

  it('maps a renewal charge, which is what matters month to month', () => {
    const [parsed] = provider().parseWebhookEvent(payload('subscription.charged'));
    expect(parsed?.type).toBe('subscription.charged');
    expect(parsed?.providerSubscriptionId).toBe('sub_1');
  });

  it('treats both failed-debit states as past due', () => {
    expect(provider().parseWebhookEvent(payload('subscription.pending'))[0]?.type).toBe(
      'subscription.past_due',
    );
    expect(provider().parseWebhookEvent(payload('subscription.halted'))[0]?.type).toBe(
      'subscription.past_due',
    );
  });

  it('treats an exhausted mandate as a cancellation, since the outcome is identical', () => {
    expect(provider().parseWebhookEvent(payload('subscription.completed'))[0]?.type).toBe(
      'subscription.cancelled',
    );
  });

  it('recovers the tenant id from notes, so a webhook can be attributed', () => {
    const [parsed] = provider().parseWebhookEvent(
      payload('subscription.activated', { notes: { tenant_id: 'tenant-abc' } }),
    );
    expect(parsed?.tenantId).toBe('tenant-abc');
  });

  it('reports the plan the subscription is on after the event', () => {
    const [parsed] = provider().parseWebhookEvent(
      payload('subscription.updated', { plan_id: 'plan_NEW' }),
    );
    expect(parsed?.providerPlanId).toBe('plan_NEW');
  });

  it('converts the billing period from unix seconds', () => {
    const [parsed] = provider().parseWebhookEvent(
      payload('subscription.charged', { current_start: 1_700_000_000, current_end: 1_702_600_000 }),
    );
    expect(parsed?.currentPeriodStart?.getTime()).toBe(1_700_000_000_000);
    expect(parsed?.currentPeriodEnd?.getTime()).toBe(1_702_600_000_000);
  });

  it('ignores events it does not model instead of guessing', () => {
    expect(provider().parseWebhookEvent(payload('payment.dispute.created'))).toEqual([]);
    expect(provider().parseWebhookEvent(null)).toEqual([]);
    expect(provider().parseWebhookEvent('not an object')).toEqual([]);
  });
});
