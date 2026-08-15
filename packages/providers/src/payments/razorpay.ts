import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  PaymentsProvider,
  CreateCheckoutSessionRequest,
  CheckoutSession,
  ChangePlanRequest,
  CancelSubscriptionOptions,
  PaymentWebhookEvent,
  PaymentWebhookEventType,
} from './types';
import { PaymentsProviderError } from './types';

const API_BASE = 'https://api.razorpay.com/v1';

/** Razorpay requires a finite mandate length; ~10 years is our "until cancelled". */
const DEFAULT_TOTAL_CYCLES = { monthly: 120, annual: 10 } as const;

/**
 * Razorpay adapter — India billing, Subscriptions API.
 *
 * Why Subscriptions rather than Orders: recurring auto-debit. An Orders-based
 * flow means a fresh payment link every cycle and a manual renewal decision
 * from the customer each month, which is the largest single source of
 * involuntary churn in Indian SaaS. Subscriptions register a UPI/card e-mandate
 * once and then debit automatically.
 *
 * Two consequences of that choice shape this file:
 *
 *   1. Razorpay needs a plan object on *its* side. Our `plans` row is not
 *      enough — `providerPlanId` must be a `plan_xxx` created on Razorpay
 *      (dashboard or API) and stored in `plans.provider_plan_ids.razorpay`
 *      (migration 0023). We do not create Razorpay plans automatically:
 *      silently minting duplicate plan objects on every deploy would be far
 *      worse than a clear error.
 *
 *   2. There is no separate "checkout session" resource. Creating a
 *      subscription returns a `short_url` — Razorpay's hosted authorisation
 *      page — which is what we hand back as `checkoutUrl`. The subscription
 *      exists in `created` state from that moment and only becomes `active`
 *      once the customer authorises the mandate, which arrives as the
 *      `subscription.activated` webhook. So the row we write at checkout time
 *      is deliberately not `active`.
 *
 * Authentication is HTTP Basic with key id + secret. Amounts are always in
 * paise; we never send a rupee figure here because plan pricing lives on
 * Razorpay's plan object, not in the request.
 */
export class RazorpayPaymentsProvider implements PaymentsProvider {
  readonly name = 'razorpay' as const;

  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
  ) {
    if (!this.keyId || !this.keySecret) {
      throw new PaymentsProviderError(
        'Razorpay key ID and secret are required.',
        'not_configured',
        this.name,
        false,
      );
    }
  }

  private authHeader(): string {
    return `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`;
  }

  /**
   * Single request funnel so error mapping, timeouts and retry classification
   * exist in exactly one place.
   *
   * The `retryable` flag matters: the caller is a server action that must
   * decide between "show the user an error" and "the charge may have gone
   * through, do not create a second subscription". A 5xx or a network failure
   * on a POST is ambiguous — flagged retryable, but the caller is expected to
   * reconcile by provider reference rather than blindly retrying.
   */
  private async request<T>(
    path: string,
    init: { method: 'GET' | 'POST' | 'PATCH'; body?: unknown },
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method: init.method,
        headers: {
          Authorization: this.authHeader(),
          'Content-Type': 'application/json',
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (cause) {
      throw new PaymentsProviderError(
        `Could not reach Razorpay: ${cause instanceof Error ? cause.message : 'network error'}`,
        'server_error',
        this.name,
        true,
      );
    }

    const text = await response.text();
    const parsed: unknown = text ? safeJson(text) : null;

    if (!response.ok) {
      throw new PaymentsProviderError(
        razorpayErrorMessage(parsed) ?? `Razorpay returned ${response.status}.`,
        mapStatusToKind(response.status),
        this.name,
        response.status === 429 || response.status >= 500,
      );
    }

    return parsed as T;
  }

  async createCheckoutSession(request: CreateCheckoutSessionRequest): Promise<CheckoutSession> {
    if (!request.providerPlanId.startsWith('plan_')) {
      throw new PaymentsProviderError(
        `"${request.providerPlanId}" is not a Razorpay plan id. Create the plan in Razorpay and store its id in plans.provider_plan_ids.razorpay before enabling checkout for this plan.`,
        'invalid_request',
        this.name,
        false,
      );
    }

    const body: Record<string, unknown> = {
      plan_id: request.providerPlanId,
      total_count: request.totalCycles ?? DEFAULT_TOTAL_CYCLES[request.billingCycle],
      quantity: 1,
      // Razorpay emails/SMSes the customer about the mandate and each debit.
      // Required by RBI e-mandate rules for pre-debit notification, so this is
      // not a preference we expose.
      customer_notify: 1,
      /*
       * Notes are the only field that survives round-trip to every webhook and
       * to the dashboard, so both of our identifiers go here. Without them a
       * support query starting from a Razorpay subscription id cannot be traced
       * back to a tenant.
       */
      notes: {
        tenant_id: request.tenantId,
        plan_id: request.planId,
        ...(request.couponCode ? { coupon_code: request.couponCode } : {}),
      },
    };

    if (request.billingStartsAt) {
      // Unix seconds. Razorpay rejects a start_at in the past, so a trial that
      // has already lapsed must simply bill immediately.
      const startAt = Math.floor(request.billingStartsAt.getTime() / 1000);
      if (startAt > Math.floor(Date.now() / 1000)) body['start_at'] = startAt;
    }

    if (request.providerOfferId) body['offer_id'] = request.providerOfferId;

    if (request.customerEmail || request.customerPhone) {
      body['notify_info'] = {
        ...(request.customerEmail ? { notify_email: request.customerEmail } : {}),
        ...(request.customerPhone ? { notify_phone: request.customerPhone } : {}),
      };
    }

    const created = await this.request<{ id?: string; short_url?: string }>('/subscriptions', {
      method: 'POST',
      body,
    });

    if (!created.id || !created.short_url) {
      throw new PaymentsProviderError(
        'Razorpay created a subscription but returned no id or authorisation URL.',
        'server_error',
        this.name,
        true,
      );
    }

    return { sessionId: created.id, checkoutUrl: created.short_url };
  }

  /**
   * Plan change.
   *
   * `schedule_change_at` is the whole reason this method exists rather than
   * cancel-and-resubscribe: cancelling would destroy the customer's mandate and
   * force them to authorise a new one, turning an upgrade into a conversion
   * step they can abandon. Razorpay switches the plan on the existing mandate
   * instead.
   */
  async changeSubscriptionPlan(request: ChangePlanRequest): Promise<void> {
    if (!request.providerPlanId.startsWith('plan_')) {
      throw new PaymentsProviderError(
        `"${request.providerPlanId}" is not a Razorpay plan id.`,
        'invalid_request',
        this.name,
        false,
      );
    }

    await this.request(`/subscriptions/${encodeURIComponent(request.providerSubscriptionId)}`, {
      method: 'PATCH',
      body: {
        plan_id: request.providerPlanId,
        schedule_change_at: request.when === 'immediate' ? 'now' : 'cycle_end',
        quantity: 1,
        ...(request.totalCycles === undefined ? {} : { remaining_count: request.totalCycles }),
        // Without this the customer is not told their recurring amount changed,
        // which RBI pre-debit notification rules require.
        customer_notify: 1,
      },
    });
  }

  async cancelSubscription(
    providerSubscriptionId: string,
    options?: CancelSubscriptionOptions,
  ): Promise<void> {
    await this.request(
      `/subscriptions/${encodeURIComponent(providerSubscriptionId)}/cancel`,
      {
        method: 'POST',
        // Default to honouring the period already paid for. Razorpay takes an
        // int, not a boolean.
        body: { cancel_at_cycle_end: (options?.atCycleEnd ?? true) ? 1 : 0 },
      },
    );
  }

  /**
   * Razorpay signs webhooks as `hmac_sha256(rawBody, webhookSecret)`, delivered
   * in the `X-Razorpay-Signature` header.
   *
   * Note the secret used here is the *webhook* secret, which is configured
   * separately from the API key secret in the Razorpay dashboard — they are not
   * interchangeable, and the webhook route constructs this class with the
   * webhook secret in the `keySecret` position for exactly this call.
   */
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader) return false;

    const expected = createHmac('sha256', this.keySecret).update(rawBody).digest('hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    const providedBuf = Buffer.from(signatureHeader, 'hex');

    return providedBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
  }

  parseWebhookEvent(payload: unknown): PaymentWebhookEvent[] {
    if (typeof payload !== 'object' || payload === null) return [];

    const body = payload as {
      event?: string;
      payload?: {
        subscription?: {
          entity?: {
            id?: string;
            plan_id?: string;
            current_start?: number;
            current_end?: number;
            notes?: Record<string, unknown>;
          };
        };
        invoice?: { entity?: { id?: string } };
      };
      created_at?: number;
    };

    const mapped = mapEventType(body.event);
    if (!mapped) return [];

    const subscription = body.payload?.subscription?.entity;
    const tenantId = subscription?.notes?.['tenant_id'];

    return [
      {
        type: mapped,
        ...(subscription?.id ? { providerSubscriptionId: subscription.id } : {}),
        ...(body.payload?.invoice?.entity?.id
          ? { providerInvoiceId: body.payload.invoice.entity.id }
          : {}),
        ...(subscription?.plan_id ? { providerPlanId: subscription.plan_id } : {}),
        ...(typeof tenantId === 'string' ? { tenantId } : {}),
        ...(subscription?.current_start
          ? { currentPeriodStart: new Date(subscription.current_start * 1000) }
          : {}),
        ...(subscription?.current_end
          ? { currentPeriodEnd: new Date(subscription.current_end * 1000) }
          : {}),
        occurredAt: body.created_at ? new Date(body.created_at * 1000) : new Date(),
      },
    ];
  }
}

/**
 * Event mapping.
 *
 * `subscription.charged` is the one that actually matters month to month —
 * `activated` fires once, at mandate authorisation, and everything after that
 * is a charge. `halted` and `pending` both mean a debit failed: `pending` is
 * mid-retry and `halted` is retries exhausted, but for our purposes both put
 * the tenant in `past_due` and the dunning grace period handles the rest.
 * `completed` (mandate exhausted its total_count) is deliberately treated as a
 * cancellation, because from the tenant's side the outcome is identical.
 */
function mapEventType(event: string | undefined): PaymentWebhookEventType | null {
  switch (event) {
    case 'subscription.activated':
    case 'subscription.authenticated':
      return 'subscription.activated';
    case 'subscription.charged':
      return 'subscription.charged';
    case 'subscription.updated':
      return 'subscription.updated';
    case 'subscription.pending':
    case 'subscription.halted':
      return 'subscription.past_due';
    case 'subscription.cancelled':
    case 'subscription.completed':
      return 'subscription.cancelled';
    case 'invoice.paid':
      return 'invoice.paid';
    case 'invoice.payment_failed':
      return 'invoice.failed';
    default:
      return null;
  }
}

function mapStatusToKind(status: number): PaymentsProviderError['kind'] {
  if (status === 401 || status === 403) return 'auth';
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

/** Razorpay nests its human-readable reason at `error.description`. */
function razorpayErrorMessage(parsed: unknown): string | null {
  if (typeof parsed !== 'object' || parsed === null) return null;
  const error = (parsed as { error?: { description?: unknown; reason?: unknown } }).error;
  if (!error) return null;
  if (typeof error.description === 'string' && error.description) return error.description;
  if (typeof error.reason === 'string' && error.reason) return error.reason;
  return null;
}
