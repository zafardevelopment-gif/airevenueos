import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  WhatsAppProvider,
  SendFreeFormRequest,
  SendTemplateRequest,
  SendResult,
  TemplateSubmission,
  TemplateSubmissionResult,
  WhatsAppStatusUpdate,
  WhatsAppInboundMessage,
} from './types';
import { WhatsAppProviderError } from './types';

/**
 * Meta WhatsApp Business Cloud API adapter.
 *
 * The only file that speaks Meta's Graph API shape. Everything upstream —
 * the outbound guard, the conversation engine, message persistence — works
 * with the `WhatsAppProvider` interface and would be unaffected by a BSP swap.
 */

const GRAPH_API_VERSION = 'v21.0';

export class MetaWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'meta_cloud';

  constructor(
    private readonly phoneNumberId: string,
    private readonly accessToken: string,
    private readonly appSecret: string,
  ) {}

  async sendFreeForm(request: SendFreeFormRequest): Promise<SendResult> {
    return this.send({
      messaging_product: 'whatsapp',
      to: stripPlus(request.to),
      type: 'text',
      text: { body: request.body },
    });
  }

  async sendTemplate(request: SendTemplateRequest): Promise<SendResult> {
    const components = request.variables?.length
      ? [
          {
            type: 'body',
            parameters: request.variables
              .sort((a, b) => a.index - b.index)
              .map((v) => ({ type: 'text', text: v.value })),
          },
        ]
      : undefined;

    return this.send({
      messaging_product: 'whatsapp',
      to: stripPlus(request.to),
      type: 'template',
      template: {
        name: request.templateName,
        language: { code: request.language },
        ...(components ? { components } : {}),
      },
    });
  }

  private async send(body: Record<string, unknown>): Promise<SendResult> {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${this.phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );

    if (!response.ok) {
      throw await this.normalizeError(response);
    }

    const data = (await response.json()) as {
      messages?: { id: string }[];
    };

    const messageId = data.messages?.[0]?.id;
    if (!messageId) {
      throw new WhatsAppProviderError(
        'Meta accepted the request but returned no message id.',
        'server_error',
        this.name,
        true,
      );
    }

    return { providerMessageId: messageId, status: 'accepted' };
  }

  async submitTemplate(submission: TemplateSubmission): Promise<TemplateSubmissionResult> {
    const businessAccountId = this.phoneNumberId; // resolved upstream to the WABA id

    const components = [
      {
        type: 'BODY',
        text: submission.body,
        ...(submission.variableNames.length
          ? {
              example: {
                body_text: [submission.variableNames.map((name) => `{{${name}}}`)],
              },
            }
          : {}),
      },
    ];

    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${businessAccountId}/message_templates`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: submission.name,
          category: submission.category.toUpperCase(),
          language: submission.language,
          components,
        }),
      },
    );

    if (!response.ok) {
      throw await this.normalizeError(response);
    }

    const data = (await response.json()) as { id: string };
    return { providerRef: data.id, status: 'submitted' };
  }

  /**
   * Verifies Meta's `X-Hub-Signature-256` header.
   *
   * This must run BEFORE the payload is parsed or trusted — an unverified
   * webhook is an open endpoint that accepts arbitrary "a customer replied"
   * events from anyone who finds the URL, which could inject fabricated
   * conversation turns into a lead's record.
   */
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader?.startsWith('sha256=')) return false;

    const expected = createHmac('sha256', this.appSecret).update(rawBody).digest('hex');
    const provided = signatureHeader.slice('sha256='.length);

    // Constant-time comparison — a naive `===` leaks timing information that
    // can be used to forge a valid signature byte by byte.
    const expectedBuf = Buffer.from(expected, 'hex');
    const providedBuf = Buffer.from(provided, 'hex');

    return (
      expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf)
    );
  }

  parseStatusWebhook(payload: unknown): WhatsAppStatusUpdate[] {
    const entries = extractEntries(payload);
    const updates: WhatsAppStatusUpdate[] = [];

    for (const change of entries) {
      const statuses = change.value?.statuses;
      if (!Array.isArray(statuses)) continue;

      for (const raw of statuses) {
        const status = raw as Partial<RawStatus>;
        if (typeof status.id !== 'string' || typeof status.status !== 'string') continue;

        const mapped = mapStatus(status.status);
        if (!mapped) continue;

        updates.push({
          providerMessageId: status.id,
          status: mapped,
          timestamp: new Date(Number(status.timestamp ?? 0) * 1000),
          ...(status.errors?.[0]?.title && { errorMessage: String(status.errors[0].title) }),
        });
      }
    }

    return updates;
  }

  parseInboundWebhook(payload: unknown): WhatsAppInboundMessage[] {
    const entries = extractEntries(payload);
    const messages: WhatsAppInboundMessage[] = [];

    for (const change of entries) {
      const rawMessages = change.value?.messages;
      if (!Array.isArray(rawMessages)) continue;

      for (const raw of rawMessages) {
        const message = raw as Partial<RawInboundMessage>;
        if (message.type !== 'text' || typeof message.text?.body !== 'string') continue;
        if (typeof message.from !== 'string' || typeof message.id !== 'string') continue;

        messages.push({
          from: `+${message.from}`,
          body: message.text.body,
          providerMessageId: message.id,
          timestamp: new Date(Number(message.timestamp ?? 0) * 1000),
        });
      }
    }

    return messages;
  }

  private async normalizeError(response: Response): Promise<WhatsAppProviderError> {
    let detail = '';
    try {
      const body = (await response.json()) as { error?: { message?: string; code?: number } };
      detail = body.error?.message ?? '';
    } catch {
      // Response body was not JSON — proceed with just the status code.
    }

    if (response.status === 401 || response.status === 403) {
      return new WhatsAppProviderError('WhatsApp credentials rejected.', 'auth', this.name, false);
    }
    if (response.status === 429) {
      return new WhatsAppProviderError('Rate limited by WhatsApp.', 'rate_limit', this.name, true);
    }
    if (detail.toLowerCase().includes('session') || detail.toLowerCase().includes('24')) {
      return new WhatsAppProviderError(
        'The 24-hour reply window has closed.',
        'session_expired',
        this.name,
        false,
      );
    }
    if (response.status >= 500) {
      return new WhatsAppProviderError('WhatsApp is unavailable.', 'server_error', this.name, true);
    }

    return new WhatsAppProviderError(
      detail || `WhatsApp request failed (${response.status}).`,
      'invalid_request',
      this.name,
      false,
    );
  }
}

function stripPlus(e164: string): string {
  return e164.startsWith('+') ? e164.slice(1) : e164;
}

function mapStatus(raw: string): WhatsAppStatusUpdate['status'] | null {
  switch (raw) {
    case 'sent':
    case 'delivered':
    case 'read':
    case 'failed':
      return raw;
    default:
      return null;
  }
}

interface WebhookChange {
  value?: {
    statuses?: unknown[];
    messages?: unknown[];
  };
}

interface RawStatus {
  id: string;
  status: string;
  timestamp: string;
  errors?: { title?: string }[];
}

interface RawInboundMessage {
  from: string;
  id: string;
  type: string;
  timestamp: string;
  text?: { body: string };
}

/** Meta wraps everything in `entry[].changes[].value` regardless of event type. */
function extractEntries(payload: unknown): WebhookChange[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const entry = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entry)) return [];

  return entry.flatMap((e) => {
    const changes = (e as { changes?: unknown })?.changes;
    return Array.isArray(changes) ? (changes as WebhookChange[]) : [];
  });
}
