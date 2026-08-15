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

/**
 * Stripe adapter — international billing (brief §"Payments").
 *
 * HONEST GAP: unlike Razorpay, which is now a real implementation, this
 * adapter still makes no API call. Checkout, plan change and cancellation
 * throw `not_configured`. It exists so that international billing is a
 * credentials-and-implementation task rather than a refactor of every call
 * site — the interface is satisfied and the webhook half is real.
 *
 * Webhook signature verification follows Stripe's documented
 * `t=<timestamp>,v1=<signature>` scheme and needs only the shared signing
 * secret, so it is implemented properly.
 */
export class StripePaymentsProvider implements PaymentsProvider {
  readonly name = 'stripe' as const;

  constructor(
    private readonly secretKey: string,
    private readonly webhookSigningSecret: string,
  ) {
    if (!this.secretKey || !this.webhookSigningSecret) {
      throw new PaymentsProviderError(
        'Stripe secret key and webhook signing secret are required.',
        'not_configured',
        this.name,
        false,
      );
    }
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- interface mandates async; real impl will await a fetch once credentials exist.
  async createCheckoutSession(_request: CreateCheckoutSessionRequest): Promise<CheckoutSession> {
    throw new PaymentsProviderError(
      'Stripe checkout is not configured in this environment — no live API credentials are available.',
      'not_configured',
      this.name,
      false,
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- interface mandates async; real impl will await a fetch once credentials exist.
  async changeSubscriptionPlan(_request: ChangePlanRequest): Promise<void> {
    throw new PaymentsProviderError(
      'Stripe plan changes are not configured in this environment.',
      'not_configured',
      this.name,
      false,
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- interface mandates async; real impl will await a fetch once credentials exist.
  async cancelSubscription(
    _providerSubscriptionId: string,
    _options?: CancelSubscriptionOptions,
  ): Promise<void> {
    throw new PaymentsProviderError(
      'Stripe subscription management is not configured in this environment.',
      'not_configured',
      this.name,
      false,
    );
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader) return false;

    const parts = Object.fromEntries(
      signatureHeader.split(',').map((entry) => {
        const [key, value] = entry.split('=');
        return [key, value] as [string, string];
      }),
    );

    const timestamp = parts.t;
    const signature = parts.v1;
    if (!timestamp || !signature) return false;

    const signedPayload = `${timestamp}.${rawBody}`;
    const expected = createHmac('sha256', this.webhookSigningSecret).update(signedPayload).digest('hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    const providedBuf = Buffer.from(signature, 'hex');

    return providedBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
  }

  parseWebhookEvent(payload: unknown): PaymentWebhookEvent[] {
    if (typeof payload !== 'object' || payload === null) return [];

    const body = payload as {
      type?: string;
      created?: number;
      data?: { object?: { id?: string; subscription?: string } };
    };

    const mapped = mapEventType(body.type);
    if (!mapped) return [];

    const objectId = body.data?.object?.id;
    const subscriptionId = body.data?.object?.subscription;

    return [
      {
        type: mapped,
        ...(subscriptionId ? { providerSubscriptionId: subscriptionId } : {}),
        ...(mapped.startsWith('invoice') && objectId ? { providerInvoiceId: objectId } : {}),
        occurredAt: body.created ? new Date(body.created * 1000) : new Date(),
      },
    ];
  }
}

function mapEventType(type: string | undefined): PaymentWebhookEventType | null {
  switch (type) {
    case 'customer.subscription.created':
      return 'subscription.activated';
    case 'customer.subscription.updated':
      return 'subscription.updated';
    case 'customer.subscription.deleted':
      return 'subscription.cancelled';
    case 'invoice.paid':
      return 'invoice.paid';
    case 'invoice.payment_failed':
      return 'invoice.failed';
    default:
      return null;
  }
}
