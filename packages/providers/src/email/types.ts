/**
 * Email provider interface.
 *
 * Narrower than a typical transactional email SDK: no attachments API, no
 * template management beyond what is needed here — the conversation engine
 * sends a subject and an HTML body, and that is the entire contract.
 */

export interface SendEmailRequest {
  from: string;
  to: string;
  subject: string;
  html: string;
  /** Customer replies route back into the unified inbox via this address. */
  replyTo?: string;
}

export interface SendEmailResult {
  providerMessageId: string;
}

export interface DomainVerificationStatus {
  spfVerified: boolean;
  dkimVerified: boolean;
  dmarcVerified: boolean;
}

export interface EmailProvider {
  readonly name: string;

  send(request: SendEmailRequest): Promise<SendEmailResult>;

  /**
   * Checks whether a sending domain's DNS records are in place.
   *
   * Called by a background job during onboarding (setup guide §4) rather than
   * on every send — DNS results are cacheable and re-checking per-email would
   * be wasted latency on the hot path.
   */
  checkDomainVerification(domain: string): Promise<DomainVerificationStatus>;

  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean;
  parseEventWebhook(payload: unknown): EmailEvent[];
}

export interface EmailEvent {
  providerMessageId: string;
  type: 'delivered' | 'opened' | 'bounced' | 'complained';
  timestamp: Date;
}

export class EmailProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'rate_limit' | 'server_error',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'EmailProviderError';
  }
}
