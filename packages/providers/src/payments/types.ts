/**
 * Payments provider interface.
 *
 * STATUS: Razorpay is a real implementation (see `razorpay.ts`) — it calls the
 * live Subscriptions API and needs only credentials in the environment.
 * Stripe remains `not_configured`; it satisfies the interface so international
 * billing can be switched on later without touching call sites, but it makes
 * no network call yet.
 *
 * Design note: nothing in this package knows about our database. A checkout
 * request therefore carries `providerPlanId` — the identifier that exists
 * inside the provider (`plan_xxx` on Razorpay, `price_xxx` on Stripe) — and it
 * is the caller's job to resolve that from `plans.provider_plan_ids`
 * (migration 0023). Doing the lookup here would give this package a database
 * dependency it deliberately does not have.
 */

export interface CreateCheckoutSessionRequest {
  tenantId: string;
  /** Our own plan uuid. Passed to the provider as a note, for reconciliation. */
  planId: string;
  /**
   * The provider's own plan/price identifier, resolved by the caller from
   * `plans.provider_plan_ids`. Razorpay rejects our uuid.
   */
  providerPlanId: string;
  billingCycle: 'monthly' | 'annual';
  /**
   * Number of billing cycles to authorise on the mandate. Razorpay requires a
   * finite `total_count` — there is no "until cancelled" option — so the
   * adapter defaults to a long horizon. This bounds the e-mandate the customer
   * signs, not their ability to cancel, which is always immediate.
   */
  totalCycles?: number;
  /** Absolute URL the customer returns to after a successful or cancelled checkout. */
  successUrl: string;
  cancelUrl: string;
  customerEmail: string;
  customerPhone?: string;
  customerName?: string;
  /** Pre-validated coupon code, if the customer applied one. Recorded as a note. */
  couponCode?: string;
  /**
   * The provider's own offer/discount identifier, if the applied coupon has
   * been mirrored into the provider. A coupon that exists only in our database
   * cannot reduce what the provider charges, so the caller must either mirror
   * it or decline to apply it at checkout.
   */
  providerOfferId?: string;
  /**
   * Begin billing only after this moment — used when a tenant subscribes while
   * still inside their free trial, so they are not charged for a period they
   * already have.
   */
  billingStartsAt?: Date;
}

export interface CheckoutSession {
  sessionId: string;
  checkoutUrl: string;
}

export interface ChangePlanRequest {
  providerSubscriptionId: string;
  /** Provider-side identifier of the plan being moved to. */
  providerPlanId: string;
  /**
   * `immediate` charges the difference now and switches now — correct for
   * upgrades. `cycle_end` keeps the current plan until the paid period expires
   * — correct for downgrades, and the reason `subscriptions.pending_plan_id`
   * exists (migration 0023).
   */
  when: 'immediate' | 'cycle_end';
  /** Cycles remaining to authorise after the change. */
  totalCycles?: number;
}

export interface CancelSubscriptionOptions {
  /**
   * Defaults to true: the customer has paid for the current period and should
   * keep it. Passing false cancels immediately and forfeits the remainder,
   * which should only happen alongside a refund or a compliance suspension.
   */
  atCycleEnd?: boolean;
}

export type PaymentWebhookEventType =
  | 'subscription.activated'
  | 'subscription.charged'
  | 'subscription.updated'
  | 'subscription.past_due'
  | 'subscription.cancelled'
  | 'invoice.paid'
  | 'invoice.failed';

export interface PaymentWebhookEvent {
  type: PaymentWebhookEventType;
  providerSubscriptionId?: string;
  providerInvoiceId?: string;
  tenantId?: string;
  /** Provider-side plan id the subscription is on *after* this event. */
  providerPlanId?: string;
  /** Billing period the provider now considers current, when it reports one. */
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  occurredAt: Date;
}

export interface PaymentsProvider {
  readonly name: 'razorpay' | 'stripe';

  createCheckoutSession(request: CreateCheckoutSessionRequest): Promise<CheckoutSession>;

  changeSubscriptionPlan(request: ChangePlanRequest): Promise<void>;

  cancelSubscription(
    providerSubscriptionId: string,
    options?: CancelSubscriptionOptions,
  ): Promise<void>;

  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;
  parseWebhookEvent(payload: unknown): PaymentWebhookEvent[];
}

export class PaymentsProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'rate_limit' | 'server_error' | 'not_configured',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'PaymentsProviderError';
  }
}
