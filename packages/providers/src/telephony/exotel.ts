import { createHash, timingSafeEqual } from 'node:crypto';
import { WebSocket } from 'ws';
import type {
  TelephonyProvider,
  TelephonyCapabilities,
  PlaceCallRequest,
  CallHandle,
  InboundCallEvent,
  MediaSocket,
  AudioFrame,
  CallStatusEvent,
} from './types';
import { TelephonyProviderError } from './types';

/**
 * Exotel adapter.
 *
 * The only file that speaks Exotel's REST + WebSocket media-stream shapes.
 * This has NOT been validated against a live Exotel account — that
 * validation is the 1-week latency spike the roadmap requires before the
 * rest of Phase 4 can be trusted end-to-end (see docs/architecture/05, "do a
 * 1-week spike before committing to the full phase"). Everything here is
 * written against Exotel's published API documentation and is structurally
 * complete, but timing behaviour, exact webhook field names, and media
 * framing edge cases can only be confirmed against a real account.
 */

const CAPABILITIES: TelephonyCapabilities = {
  supportsDtmf: true,
  supportsCallTransfer: true,
  supportsRecording: true,
  maxRingSeconds: 45,
};

export class ExotelTelephonyProvider implements TelephonyProvider {
  readonly name = 'exotel';
  readonly capabilities = CAPABILITIES;

  private inboundHandler:
    | ((event: InboundCallEvent) => Promise<{ accept: boolean }>)
    | undefined;

  constructor(
    private readonly sid: string,
    private readonly apiKey: string,
    private readonly apiToken: string,
    private readonly subdomain: string = 'api.exotel.com',
  ) {}

  async placeCall(request: PlaceCallRequest): Promise<CallHandle> {
    const url = `https://${this.subdomain}/v1/Accounts/${this.sid}/Calls/connect.json`;

    const body = new URLSearchParams({
      From: request.from,
      To: request.to,
      CallerId: request.from,
      StatusCallback: request.statusCallbackUrl,
      // Exotel's Voicebot applet streams call audio to this URL over WSS —
      // the media plane implements the frame protocol documented in
      // packages/providers/src/telephony/exotel.ts (this file, below).
      StreamUrl: request.mediaStreamUrl,
      TimeLimit: String(
        Math.min(request.timeoutSeconds ?? CAPABILITIES.maxRingSeconds, CAPABILITIES.maxRingSeconds),
      ),
    });

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.apiKey}:${this.apiToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });

    if (!response.ok) {
      throw await this.normalizeError(response);
    }

    const data = (await response.json()) as { Call?: { Sid?: string; Status?: string } };
    const callSid = data.Call?.Sid;
    if (!callSid) {
      throw new TelephonyProviderError(
        'Exotel accepted the request but returned no call id.',
        'server_error',
        this.name,
        true,
      );
    }

    return {
      providerCallId: callSid,
      status: data.Call?.Status === 'in-progress' ? 'ringing' : 'queued',
    };
  }

  onInboundCall(handler: (event: InboundCallEvent) => Promise<{ accept: boolean }>): void {
    // Registered here; actually invoked by the web app's inbound-call webhook
    // route, which looks up the provider instance for the receiving number
    // and calls this handler. Exotel's inbound flow answers via ExoML
    // returned synchronously from that webhook, not a separate API call —
    // unlike outbound placeCall, so `answerToken` there is the webhook
    // request itself.
    this.inboundHandler = handler;
  }

  /** @internal invoked by the inbound webhook route; not part of the public interface surface used elsewhere. */
  async handleInboundWebhook(event: InboundCallEvent): Promise<{ accept: boolean }> {
    if (!this.inboundHandler) {
      return { accept: false };
    }
    return this.inboundHandler(event);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- interface requires Promise<MediaSocket>; this path always throws synchronously
  async attachMediaStream(_providerCallId: string): Promise<MediaSocket> {
    // In production this does not open a new outbound connection — Exotel
    // connects TO the media plane's WSS endpoint (the StreamUrl passed to
    // placeCall). This method exists so the interface is symmetric and so a
    // future provider that initiates the connection itself (rather than
    // being connected to) can implement it meaningfully. For Exotel, the
    // media plane's WS server accepts the incoming connection and wraps it
    // in an ExotelMediaSocket directly — see apps/media.
    throw new TelephonyProviderError(
      'Exotel media streams are provider-initiated. The media plane WS server ' +
        'wraps the inbound connection directly rather than calling attachMediaStream.',
      'invalid_request',
      this.name,
      false,
    );
  }

  async hangup(providerCallId: string): Promise<void> {
    const url = `https://${this.subdomain}/v1/Accounts/${this.sid}/Calls/${providerCallId}.json`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.apiKey}:${this.apiToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ Status: 'completed' }),
    });

    if (!response.ok) {
      throw await this.normalizeError(response);
    }
  }

  /**
   * ⚠️ UNCONFIRMED — placeholder scheme, not a verified Exotel signing method.
   *
   * Exotel's webhook signing varies by subscription tier and is not
   * consistently documented publicly. This computes a hash over the callback
   * URL and body together as a reasonable placeholder (most providers sign
   * over the full payload, not just the URL, which a body-blind scheme would
   * miss entirely — a forged body with a valid URL would otherwise pass).
   * The exact algorithm MUST be confirmed from the account's dashboard
   * webhook configuration during the Phase 4 latency/integration spike before
   * this is trusted in production; treat every result from this method as
   * provisional until then.
   */
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null, url: string): boolean {
    if (!signatureHeader) return false;

    const expected = createHash('sha256').update(`${url}${rawBody}${this.apiToken}`).digest('hex');
    const expectedBuf = Buffer.from(expected, 'hex');
    const providedBuf = Buffer.from(signatureHeader, 'hex');

    return (
      expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf)
    );
  }

  parseStatusWebhook(payload: unknown): CallStatusEvent | null {
    if (typeof payload !== 'object' || payload === null) return null;
    const body = payload as Record<string, unknown>;

    const callSid = body.CallSid;
    const status = body.Status;
    if (typeof callSid !== 'string' || typeof status !== 'string') return null;

    const mapped = mapExotelStatus(status);
    if (!mapped) return null;

    const durationRaw = body.DialCallDuration ?? body.Duration;
    const duration = typeof durationRaw === 'string' ? Number(durationRaw) : undefined;

    return {
      providerCallId: callSid,
      status: mapped,
      ...(duration !== undefined && !Number.isNaN(duration) && { durationSeconds: duration }),
      ...(typeof body.RecordingUrl === 'string' && {}),
      timestamp: new Date(),
    };
  }

  private async normalizeError(response: Response): Promise<TelephonyProviderError> {
    let detail = '';
    try {
      const body = (await response.json()) as { RestException?: { Message?: string } };
      detail = body.RestException?.Message ?? '';
    } catch {
      // Non-JSON error body — classify by status code alone.
    }

    if (response.status === 401 || response.status === 403) {
      return new TelephonyProviderError('Exotel credentials rejected.', 'auth', this.name, false);
    }
    if (response.status === 429) {
      return new TelephonyProviderError('Rate limited by Exotel.', 'rate_limit', this.name, true);
    }
    if (response.status >= 500) {
      return new TelephonyProviderError('Exotel is unavailable.', 'server_error', this.name, true);
    }
    return new TelephonyProviderError(
      detail || `Exotel request failed (${response.status}).`,
      'invalid_request',
      this.name,
      false,
    );
  }
}

function mapExotelStatus(raw: string): CallStatusEvent['status'] | null {
  switch (raw.toLowerCase()) {
    case 'queued':
      return 'queued';
    case 'ringing':
      return 'ringing';
    case 'in-progress':
      return 'connected';
    case 'completed':
      return 'completed';
    case 'failed':
      return 'failed';
    case 'no-answer':
      return 'no_answer';
    case 'busy':
      return 'busy';
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Media socket
// ---------------------------------------------------------------------------

/**
 * Wraps a raw WebSocket connection from Exotel's Voicebot Applet media
 * stream into the provider-agnostic `MediaSocket` interface.
 *
 * Exotel's stream protocol (per public docs): JSON text frames with a `event`
 * field — `connected`, `start`, `media` (base64 mulaw payload), `stop` — sent
 * over the same WS in both directions. This wrapper decodes/encodes that
 * framing so the media plane's call-session actor only ever sees raw
 * `AudioFrame`s, never Exotel's JSON envelope.
 *
 * ⚠️ Frame field names and event sequencing are based on Exotel's published
 * documentation and have not been confirmed against a live stream — this is
 * precisely what the latency spike validates before Phase 4 is considered
 * trustworthy end-to-end.
 */
export class ExotelMediaSocket implements MediaSocket {
  private frameHandler: ((frame: AudioFrame) => void) | undefined;
  private closeHandler: ((reason: string) => void) | undefined;
  private streamSid: string | undefined;

  constructor(private readonly ws: WebSocket) {
    this.ws.on('message', (raw: Buffer) => {
      this.handleMessage(raw);
    });
    this.ws.on('close', (code: number) => {
      this.closeHandler?.(`WebSocket closed (${code})`);
    });
    this.ws.on('error', (err: Error) => {
      this.closeHandler?.(`WebSocket error: ${err.message}`);
    });
  }

  send(frame: AudioFrame): void {
    if (this.ws.readyState !== WebSocket.OPEN || !this.streamSid) return;

    this.ws.send(
      JSON.stringify({
        event: 'media',
        stream_sid: this.streamSid,
        media: { payload: Buffer.from(frame.payload).toString('base64') },
      }),
    );
  }

  onFrame(handler: (frame: AudioFrame) => void): void {
    this.frameHandler = handler;
  }

  onClose(handler: (reason: string) => void): void {
    this.closeHandler = handler;
  }

  /**
   * Flushes any buffered outbound audio at the provider.
   *
   * This is what makes barge-in perceptible: without it, already-buffered
   * audio keeps playing for a second or more after the AI has "stopped" —
   * see architecture doc §7 media-plane protocol.
   */
  clear(): void {
    if (this.ws.readyState !== WebSocket.OPEN || !this.streamSid) return;
    this.ws.send(JSON.stringify({ event: 'clear', stream_sid: this.streamSid }));
  }

  close(): void {
    this.ws.close();
  }

  private handleMessage(raw: Buffer): void {
    let message: unknown;
    try {
      message = JSON.parse(raw.toString('utf-8'));
    } catch {
      return;
    }

    if (typeof message !== 'object' || message === null) return;
    const body = message as Record<string, unknown>;

    switch (body.event) {
      case 'start': {
        const start = body.start as { streamSid?: string } | undefined;
        if (typeof start?.streamSid === 'string') this.streamSid = start.streamSid;
        return;
      }
      case 'media': {
        const media = body.media as { payload?: string } | undefined;
        if (typeof media?.payload !== 'string') return;
        this.frameHandler?.({
          payload: new Uint8Array(Buffer.from(media.payload, 'base64')),
          encoding: 'mulaw8000',
        });
        return;
      }
      case 'stop':
        this.closeHandler?.('Provider sent stop event');
        return;
      default:
        return;
    }
  }
}
