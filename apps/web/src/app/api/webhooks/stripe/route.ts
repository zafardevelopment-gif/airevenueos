import { NextResponse, type NextRequest } from 'next/server';
import { StripePaymentsProvider } from '@arvo/providers';
import { WebhookClient } from '@arvo/db';

/**
 * Stripe billing webhook. Same honest-gap shape as the Razorpay route
 * (apps/web/src/app/api/webhooks/razorpay/route.ts) — signature verification
 * and status resolution are real; nothing populates a real
 * `provider_subscription_id`/`provider_invoice_id` until checkout itself is
 * wired up with live Stripe credentials.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.text();
  const signature = request.headers.get('stripe-signature');

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('[webhook:stripe] STRIPE_WEBHOOK_SECRET not configured');
    return new NextResponse('Server misconfigured', { status: 500 });
  }

  const provider = new StripePaymentsProvider('unused', webhookSecret);

  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new NextResponse('Bad Request', { status: 400 });
  }

  const events = provider.parseWebhookEvent(payload);

  for (const event of events) {
    if (event.providerSubscriptionId) {
      const { data: subscription } = await WebhookClient.findSubscriptionByProviderRef(
        event.providerSubscriptionId,
      );
      if (subscription) {
        const status =
          event.type === 'subscription.activated'
            ? 'active'
            : event.type === 'subscription.cancelled'
              ? 'cancelled'
              : null;
        if (status) {
          await WebhookClient.updateSubscriptionStatus(subscription.id, {
            status,
            ...(status === 'cancelled' ? { cancelled_at: event.occurredAt.toISOString() } : {}),
          });
        }
      }
    }

    if (event.providerInvoiceId) {
      const { data: invoice } = await WebhookClient.findInvoiceByProviderRef(event.providerInvoiceId);
      if (invoice) {
        const status = event.type === 'invoice.paid' ? 'paid' : event.type === 'invoice.failed' ? 'open' : null;
        if (status) {
          await WebhookClient.updateInvoiceStatus(invoice.id, {
            status,
            ...(status === 'paid' ? { paid_at: event.occurredAt.toISOString() } : {}),
          });
        }
      }
    }
  }

  return new NextResponse('OK', { status: 200 });
}
