import { NextResponse, type NextRequest } from 'next/server';
import { ResendEmailProvider } from '@arvo/providers';
import { WebhookClient } from '@arvo/db';

/**
 * Resend delivery-events webhook.
 *
 * Unlike WhatsApp, Resend's webhook payload does not carry a tenant-routing
 * hint the way a phone_number_id does — the message id itself is the join key
 * back to our own `messages.provider_ref`, which is globally unique. Resend is
 * configured platform-wide (one account per environment, not per tenant), so
 * verification uses the platform's single webhook secret rather than a
 * per-tenant one.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.text();
  const signature = request.headers.get('svix-signature');

  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('[webhook:email] RESEND_WEBHOOK_SECRET not configured');
    return new NextResponse('Server misconfigured', { status: 500 });
  }

  const provider = new ResendEmailProvider('', webhookSecret);

  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    return new NextResponse('Forbidden', { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new NextResponse('Bad Request', { status: 400 });
  }

  const events = provider.parseEventWebhook(payload);

  for (const event of events) {
    const patch: Record<string, unknown> = {};
    if (event.type === 'delivered') patch.status = 'delivered';
    if (event.type === 'bounced') {
      patch.status = 'failed';
      patch.failure_reason = 'Bounced';
    }
    if (Object.keys(patch).length === 0) continue;

    await WebhookClient.updateMessageByProviderRef(event.providerMessageId, patch);
  }

  return new NextResponse('OK', { status: 200 });
}
