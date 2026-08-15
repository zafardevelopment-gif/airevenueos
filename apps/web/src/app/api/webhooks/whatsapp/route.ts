import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { MetaWhatsAppProvider } from '@arvo/providers';
import { WebhookClient, VaultClient } from '@arvo/db';

/**
 * WhatsApp Cloud API webhook.
 *
 * Two responsibilities Meta requires of this exact URL:
 *
 *  - GET handles the one-time subscription verification (`hub.challenge`).
 *  - POST receives inbound messages and delivery/read status updates.
 *
 * The handler is deliberately thin: verify signature → look up tenant →
 * enqueue → 200. Doing real work inline (calling the LLM, retrieval) would
 * hold the connection open, and Meta retries aggressively on slow responses —
 * a slow handler turns one event into a thundering herd of duplicates.
 *
 * All database access goes through `WebhookClient` from `@arvo/db` — the one
 * sanctioned cross-tenant surface, since a webhook payload arrives before any
 * tenant is known and cannot use `TenantScopedClient`.
 */

export function GET(request: NextRequest): NextResponse {
  const params = request.nextUrl.searchParams;
  const mode = params.get('hub.mode');
  const token = params.get('hub.verify_token');
  const challenge = params.get('hub.challenge');

  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === 'subscribe' && token && expectedToken && challenge && tokensMatch(token, expectedToken)) {
    return new NextResponse(challenge, { status: 200 });
  }

  return new NextResponse('Forbidden', { status: 403 });
}

function tokensMatch(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);
  return providedBuf.length === expectedBuf.length && timingSafeEqual(providedBuf, expectedBuf);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const rawBody = await request.text();
  const signature = request.headers.get('x-hub-signature-256');

  // Signature verification needs the tenant's app secret, but Meta's payload
  // does not carry a tenant id directly — it carries the receiving phone
  // number's id, which is how the channel (and therefore tenant and secret)
  // is resolved. Until the channel is found there is nothing to verify
  // against, so the payload's phone_number_id is read first and treated as
  // untrusted routing information only, never as authorization.
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new NextResponse('Bad Request', { status: 400 });
  }

  const phoneNumberId = extractPhoneNumberId(payload);
  if (!phoneNumberId) {
    // No identifiable channel — nothing to process, but still 200 so Meta
    // does not retry a payload shape we will never be able to route.
    return new NextResponse('OK', { status: 200 });
  }

  const { data: channel } = await WebhookClient.findWhatsAppChannel(phoneNumberId);
  if (!channel) {
    return new NextResponse('OK', { status: 200 });
  }

  const credentials = await resolveWhatsAppSecret(channel.secret_ref);
  if (!credentials) {
    console.error('[webhook:whatsapp] could not resolve credentials', { channelId: channel.id });
    return new NextResponse('OK', { status: 200 });
  }

  const provider = new MetaWhatsAppProvider(
    phoneNumberId,
    credentials.accessToken,
    credentials.appSecret,
  );

  if (!provider.verifyWebhookSignature(rawBody, signature)) {
    console.error('[webhook:whatsapp] signature verification failed', { channelId: channel.id });
    return new NextResponse('Forbidden', { status: 403 });
  }

  const inboundMessages = provider.parseInboundWebhook(payload);
  const statusUpdates = provider.parseStatusWebhook(payload);

  for (const message of inboundMessages) {
    await enqueueInboundMessage(channel.tenant_id, message);
  }

  for (const update of statusUpdates) {
    await applyStatusUpdate(channel.tenant_id, update);
  }

  return new NextResponse('OK', { status: 200 });
}

async function enqueueInboundMessage(
  tenantId: string,
  message: { from: string; body: string; providerMessageId: string },
): Promise<void> {
  const { data: lead } = await WebhookClient.findLeadByPhone(tenantId, message.from);

  if (!lead) {
    // An inbound message from a number with no lead record is out of scope
    // for MVP inbound lead creation — logged so it is visible, not silently
    // dropped, but not enqueued for the conversation engine.
    console.warn('[webhook:whatsapp] inbound message from unknown lead', {
      tenantId,
      from: message.from,
    });
    return;
  }

  const { data: employee } = await WebhookClient.findActiveEmployeeForChannel(
    tenantId,
    'whatsapp',
  );
  if (!employee) return;

  let { data: conversation } = await WebhookClient.findActiveConversation(
    tenantId,
    lead.id,
    'whatsapp',
  );

  if (!conversation) {
    const { data: created } = await WebhookClient.createConversation({
      tenant_id: tenantId,
      lead_id: lead.id,
      employee_id: employee.id,
      channel: 'whatsapp',
      direction: 'inbound',
    });
    conversation = created ?? null;
  }

  if (!conversation) return;

  await WebhookClient.enqueueJob(tenantId, 'process_message', {
    conversationId: conversation.id,
    incomingText: message.body,
  });

  await WebhookClient.insertMessage({
    tenant_id: tenantId,
    conversation_id: conversation.id,
    lead_id: lead.id,
    channel: 'whatsapp',
    direction: 'inbound',
    body: message.body,
    status: 'delivered',
    provider_ref: message.providerMessageId,
  });
}

async function applyStatusUpdate(
  tenantId: string,
  update: { providerMessageId: string; status: string; errorMessage?: string },
): Promise<void> {
  const patch: Record<string, unknown> = { status: update.status };
  if (update.status === 'delivered') patch.delivered_at = new Date().toISOString();
  if (update.status === 'read') patch.read_at = new Date().toISOString();
  if (update.status === 'failed' && update.errorMessage) patch.failure_reason = update.errorMessage;

  await WebhookClient.updateMessageStatus(tenantId, update.providerMessageId, patch);
}

function extractPhoneNumberId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const entry = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entry)) return null;

  for (const e of entry) {
    const changes = (e as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const id = (change as { value?: { metadata?: { phone_number_id?: string } } })?.value
        ?.metadata?.phone_number_id;
      if (typeof id === 'string') return id;
    }
  }
  return null;
}

/**
 * Resolves the vault reference stored on the channel into real credentials.
 *
 * `secret_ref` is a `vault.secrets.id` (migration 0018) holding a JSON blob
 * `{accessToken, appSecret}` — one vault entry per channel, since Supabase
 * Vault stores a single secret string per row rather than a struct.
 *
 * Falls back to shared env vars ONLY when the channel has no `secret_ref` at
 * all — a channel that HAS one but fails to resolve (vault outage, malformed
 * payload) must fail closed rather than silently verify against the
 * platform-wide env-var secret, which would authenticate the wrong tenant's
 * requests against a shared credential the moment more than one tenant has a
 * WhatsApp channel connected. The env-var path exists only for the
 * single-tenant/local-dev case where no channel has connected yet (no
 * OAuth/connect flow writes `secret_ref` today — see docs/PHASE-9-SUMMARY.md).
 */
async function resolveWhatsAppSecret(
  secretRef: string | null,
): Promise<{ accessToken: string; appSecret: string } | null> {
  if (secretRef) {
    const raw = await VaultClient.read(secretRef);
    if (!raw) return null; // Fail closed — do not fall back to a shared secret for a connected channel.

    try {
      const parsed = JSON.parse(raw) as { accessToken?: string; appSecret?: string };
      if (parsed.accessToken && parsed.appSecret) {
        return { accessToken: parsed.accessToken, appSecret: parsed.appSecret };
      }
    } catch {
      // Malformed vault payload for a connected channel — fail closed, do not fall through.
    }
    return null;
  }

  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (!accessToken || !appSecret) return null;
  return { accessToken, appSecret };
}
