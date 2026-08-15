/**
 * WhatsApp Business Provider interface.
 *
 * The brief names Meta's Cloud API specifically, but this stays behind an
 * interface for the same reason every other provider does: a BSP (Business
 * Solution Provider) swap should touch one adapter file, not the outbound
 * guard, the conversation engine, or the compliance centre UI.
 *
 * Deliberately narrow — it does not expose Meta's full Graph API, only what
 * the product needs: sending a free-form reply, sending a template, and
 * managing template lifecycle. Anything else is a capability the business
 * logic should not be reaching for.
 */

export interface WhatsAppTemplateVariable {
  index: number;
  value: string;
}

export interface SendFreeFormRequest {
  to: string; // E.164
  body: string;
}

export interface SendTemplateRequest {
  to: string;
  templateName: string;
  language: string;
  variables?: WhatsAppTemplateVariable[];
}

export interface SendResult {
  providerMessageId: string;
  status: 'accepted';
}

export interface TemplateSubmission {
  name: string;
  category: 'utility' | 'marketing' | 'authentication';
  language: string;
  body: string;
  /** Variable placeholders in order, e.g. ["customer_name", "order_id"]. */
  variableNames: string[];
}

export interface TemplateSubmissionResult {
  providerRef: string;
  status: 'submitted';
}

/** A webhook delivery/read receipt, normalized from the provider's payload shape. */
export interface WhatsAppStatusUpdate {
  providerMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  errorMessage?: string;
  timestamp: Date;
}

/** A normalized inbound message, from the provider's webhook payload shape. */
export interface WhatsAppInboundMessage {
  from: string; // E.164
  body: string;
  providerMessageId: string;
  timestamp: Date;
}

export interface WhatsAppProvider {
  readonly name: string;

  sendFreeForm(request: SendFreeFormRequest): Promise<SendResult>;
  sendTemplate(request: SendTemplateRequest): Promise<SendResult>;
  submitTemplate(submission: TemplateSubmission): Promise<TemplateSubmissionResult>;

  /** Verifies a webhook's signature before the payload is trusted. */
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;

  parseStatusWebhook(payload: unknown): WhatsAppStatusUpdate[];
  parseInboundWebhook(payload: unknown): WhatsAppInboundMessage[];
}

export class WhatsAppProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'rate_limit' | 'session_expired' | 'server_error',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'WhatsAppProviderError';
  }
}
