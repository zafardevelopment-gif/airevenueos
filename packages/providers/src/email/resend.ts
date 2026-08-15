import { createHmac, timingSafeEqual } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import type {
  EmailProvider,
  SendEmailRequest,
  SendEmailResult,
  DomainVerificationStatus,
  EmailEvent,
} from './types';
import { EmailProviderError } from './types';

/**
 * Resend adapter.
 *
 * Chosen for the reference implementation over raw SES because DNS/domain
 * verification and webhook signing are simpler to integrate correctly, which
 * matters for the onboarding flow's "sending domain setup" step (setup guide
 * §4). The interface makes an SES swap a second adapter file, not a rewrite.
 */
export class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';

  constructor(
    private readonly apiKey: string,
    private readonly webhookSecret: string,
  ) {}

  async send(request: SendEmailRequest): Promise<SendEmailResult> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: request.from,
        to: [request.to],
        subject: request.subject,
        html: request.html,
        ...(request.replyTo ? { reply_to: request.replyTo } : {}),
      }),
    });

    if (!response.ok) {
      throw await this.normalizeError(response);
    }

    const data = (await response.json()) as { id: string };
    return { providerMessageId: data.id };
  }

  /**
   * DNS-based verification for SPF, DKIM and DMARC.
   *
   * Checks record *presence*, not full deliverability — a record can exist and
   * still be misconfigured. This is the same limitation any onboarding flow
   * has: "the record exists" is what we can verify programmatically; "mail
   * actually lands in the inbox" needs a real send and a few days of sending
   * reputation, per the setup guide's own troubleshooting note.
   */
  async checkDomainVerification(domain: string): Promise<DomainVerificationStatus> {
    const [spf, dkim, dmarc] = await Promise.all([
      this.hasSpfRecord(domain),
      this.hasDkimRecord(domain),
      this.hasDmarcRecord(domain),
    ]);

    return { spfVerified: spf, dkimVerified: dkim, dmarcVerified: dmarc };
  }

  private async hasSpfRecord(domain: string): Promise<boolean> {
    const records = await this.safeResolveTxt(domain);
    return records.some((r) => r.startsWith('v=spf1'));
  }

  private async hasDkimRecord(domain: string): Promise<boolean> {
    // Resend's DKIM selector is "resend" by convention for domains added
    // through their dashboard/API.
    const records = await this.safeResolveTxt(`resend._domainkey.${domain}`);
    return records.some((r) => r.includes('v=DKIM1'));
  }

  private async hasDmarcRecord(domain: string): Promise<boolean> {
    const records = await this.safeResolveTxt(`_dmarc.${domain}`);
    return records.some((r) => r.startsWith('v=DMARC1'));
  }

  private async safeResolveTxt(hostname: string): Promise<string[]> {
    try {
      const records = await resolveTxt(hostname);
      return records.map((parts) => parts.join(''));
    } catch {
      // NXDOMAIN or no TXT records — the record simply is not there yet,
      // which is a normal state during onboarding, not an error to surface.
      return [];
    }
  }

  /**
   * Verifies Resend's Svix-based webhook signature.
   *
   * Same principle as the WhatsApp adapter: verify before parsing. An
   * unverified email-events webhook would let anyone mark a message
   * "delivered" or "bounced" for any conversation.
   */
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
    if (!signatureHeader) return false;

    // Svix signatures are space-separated "v1,<base64>" entries; any one
    // matching is sufficient (supports secret rotation).
    const candidates = signatureHeader.split(' ').flatMap((entry) => {
      const [version, sig] = entry.split(',');
      return version === 'v1' && sig ? [sig] : [];
    });

    if (candidates.length === 0) return false;

    const expected = createHmac('sha256', this.webhookSecret).update(rawBody).digest('base64');
    const expectedBuf = Buffer.from(expected, 'base64');

    return candidates.some((sig) => {
      const provided = Buffer.from(sig, 'base64');
      return provided.length === expectedBuf.length && timingSafeEqual(expectedBuf, provided);
    });
  }

  parseEventWebhook(payload: unknown): EmailEvent[] {
    if (typeof payload !== 'object' || payload === null) return [];

    const body = payload as { type?: string; data?: { email_id?: string; created_at?: string } };
    const mapped = mapEventType(body.type);

    if (!mapped || !body.data?.email_id) return [];

    return [
      {
        providerMessageId: body.data.email_id,
        type: mapped,
        timestamp: body.data.created_at ? new Date(body.data.created_at) : new Date(),
      },
    ];
  }

  private async normalizeError(response: Response): Promise<EmailProviderError> {
    let detail = '';
    try {
      const body = (await response.json()) as { message?: string };
      detail = body.message ?? '';
    } catch {
      // Non-JSON body — fall through to status-based classification.
    }

    if (response.status === 401 || response.status === 403) {
      return new EmailProviderError('Email provider credentials rejected.', 'auth', this.name, false);
    }
    if (response.status === 429) {
      return new EmailProviderError('Rate limited by the email provider.', 'rate_limit', this.name, true);
    }
    if (response.status >= 500) {
      return new EmailProviderError('The email provider is unavailable.', 'server_error', this.name, true);
    }

    return new EmailProviderError(
      detail || `Email send failed (${response.status}).`,
      'invalid_request',
      this.name,
      false,
    );
  }
}

function mapEventType(type: string | undefined): EmailEvent['type'] | null {
  switch (type) {
    case 'email.delivered':
      return 'delivered';
    case 'email.opened':
      return 'opened';
    case 'email.bounced':
      return 'bounced';
    case 'email.complained':
      return 'complained';
    default:
      return null;
  }
}
