import { NextResponse, type NextRequest } from 'next/server';
import { RazorpayPaymentsProvider } from '@arvo/providers';
import type { PaymentWebhookEvent } from '@arvo/providers';
import { WebhookClient } from '@arvo/db';

/**
 * Razorpay billing webhook.
 *
 * This route is the **only** place a subscription becomes `active`. The
 * checkout server action creates the subscription at Razorpay and records its
 * id, but a customer who opens the hosted authorisation page and closes it has
 * paid nothing — entitlement must follow the provider's confirmation, never our
 * own optimism. See `apps/web/src/app/(app)/billing/actions.ts`.
 *
 * Register these events in the Razorpay dashboard:
 *   subscription.activated, subscription.charged, subscription.updated,
 *   subscription.pending, subscription.halted, subscription.cancelled,
 *   subscription.completed, invoice.paid, invoice.payment_failed
 *
 * Idempotency: Razorpay retries until it receives a 2xx, so every handler below
 * is safe to run twice. We return 200 for a *verified* payload we simply do not
 * act on — returning an error would make Razorpay retry an event we have
 * deliberately ignored, indefinitely.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.text();
  const signature = request.headers.get('x-razorpay-signature');

  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('[webhook:razorpay] RAZORPAY_WEBHOOK_SECRET not configured');
    return new NextResponse('Server misconfigured', { status: 500 });
  }

  /*
   * The webhook secret sits in the keySecret position because
   * `verifyWebhookSignature` is the only method used here, and it signs with the
   * webhook secret — which Razorpay issues separately from the API key secret.
   * The key id is irrelevant to verification, hence the placeholder.
   */
  const provider = new RazorpayPaymentsProvider('unused', webhookSecret);

  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new NextResponse('Bad Request', { status: 400 });
  }

  for (const event of provider.parseWebhookEvent(payload)) {
    try {
      if (event.providerSubscriptionId) await handleSubscriptionEvent(event);
      if (event.providerInvoiceId) await handleInvoiceEvent(event);
    } catch (cause) {
      /*
       * A transient database failure should be retried, and Razorpay retries on
       * any non-2xx — so surface it rather than swallowing it. The cost is that
       * already-processed events in this batch run again, which every handler
       * here tolerates.
       */
      console.error('[webhook:razorpay] handler failed', { type: event.type, cause });
      return new NextResponse('Retry', { status: 500 });
    }
  }

  return new NextResponse('OK', { status: 200 });
}

async function handleSubscriptionEvent(event: PaymentWebhookEvent): Promise<void> {
  const { data: subscription } = await WebhookClient.findSubscriptionByProviderRef(
    event.providerSubscriptionId as string,
  );
  if (!subscription) {
    // A subscription we have no record of — usually a test event, or one created
    // directly in the Razorpay dashboard. Nothing to reconcile.
    console.warn('[webhook:razorpay] no local subscription for provider ref', {
      providerSubscriptionId: event.providerSubscriptionId,
    });
    return;
  }

  const patch: Record<string, unknown> = {};

  switch (event.type) {
    case 'subscription.activated':
    case 'subscription.charged':
      /*
       * The moment money becomes real. `charged` also covers every renewal, so
       * it does the same work as `activated` — activation is simply the first
       * charge in the series.
       */
      patch['status'] = 'active';
      patch['cancelled_at'] = null;
      break;

    case 'subscription.past_due':
      // A debit failed. The grace period, retries and eventual suspension are
      // driven off this status by the billing worker, not by this route.
      patch['status'] = 'past_due';
      break;

    case 'subscription.cancelled':
      patch['status'] = 'cancelled';
      patch['cancelled_at'] = event.occurredAt.toISOString();
      patch['cancel_at_period_end'] = false;
      break;

    case 'subscription.updated':
      // Nothing status-wise; the plan reconciliation below is the only thing an
      // update meaningfully tells us.
      break;

    default:
      return;
  }

  if (event.currentPeriodStart) {
    patch['current_period_start'] = event.currentPeriodStart.toISOString();
  }
  if (event.currentPeriodEnd) {
    patch['current_period_end'] = event.currentPeriodEnd.toISOString();
  }

  /*
   * Plan reconciliation.
   *
   * Razorpay is the authority on which plan the mandate now charges for, so its
   * `plan_id` wins over our row. This is also what promotes a scheduled
   * downgrade: `pending_plan_id` was parked when the customer requested it, and
   * when Razorpay confirms the switch at cycle end this moves `plan_id` and
   * clears the schedule.
   */
  if (event.providerPlanId) {
    const { data: plan } = await WebhookClient.findPlanByProviderRef(
      'razorpay',
      event.providerPlanId,
    );
    if (plan && plan.id !== subscription.plan_id) {
      patch['plan_id'] = plan.id;
      patch['pending_plan_id'] = null;
      patch['pending_plan_effective_at'] = null;
    } else if (plan && subscription.pending_plan_id === plan.id) {
      // Provider is already on the pending plan and our row agrees — clear the
      // schedule so the UI stops advertising a change that has happened.
      patch['pending_plan_id'] = null;
      patch['pending_plan_effective_at'] = null;
    }
  }

  if (Object.keys(patch).length === 0) return;

  const { error } = await WebhookClient.updateSubscriptionStatus(subscription.id, patch);
  if (error) throw new Error(`subscription update failed: ${error.message}`);
}

async function handleInvoiceEvent(event: PaymentWebhookEvent): Promise<void> {
  const { data: invoice } = await WebhookClient.findInvoiceByProviderRef(
    event.providerInvoiceId as string,
  );
  if (!invoice) return;

  const status =
    event.type === 'invoice.paid' ? 'paid' : event.type === 'invoice.failed' ? 'open' : null;
  if (!status) return;

  const { error } = await WebhookClient.updateInvoiceStatus(invoice.id, {
    status,
    ...(status === 'paid' ? { paid_at: event.occurredAt.toISOString() } : {}),
  });
  if (error) throw new Error(`invoice update failed: ${error.message}`);
}
