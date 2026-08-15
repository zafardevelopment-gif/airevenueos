/**
 * Telephony provider interface.
 *
 * This is the leakiest abstraction in the system — flagged as such in the
 * architecture doc (§7): Exotel and Twilio differ in media protocol, DTMF
 * handling, and call-state vocabulary in ways a thin interface cannot fully
 * paper over. The interface below holds for the common path (place/receive/
 * stream); provider-specific quirks are expected to surface as adapter-local
 * code behind the `capabilities` object, never as leaked types in business
 * logic.
 *
 * Deliberately does NOT expose Exotel's or Twilio's SDK types. The media
 * plane, the turn-taking state machine, and the outbound guard all work
 * against this interface only.
 */

export interface PlaceCallRequest {
  to: string; // E.164
  from: string; // E.164, a number owned by the tenant
  /** Absolute URL the provider posts call-status webhooks to. */
  statusCallbackUrl: string;
  /** Absolute WSS URL the provider streams call audio to/from. */
  mediaStreamUrl: string;
  /** Seconds to ring before giving up. */
  timeoutSeconds?: number;
}

export interface CallHandle {
  providerCallId: string;
  status: 'queued' | 'ringing';
}

export type CallStatus =
  | 'queued' | 'ringing' | 'connected' | 'completed'
  | 'failed' | 'no_answer' | 'busy' | 'voicemail';

export interface CallStatusEvent {
  providerCallId: string;
  status: CallStatus;
  /** Present once the call ends. */
  durationSeconds?: number;
  hangupCause?: string;
  timestamp: Date;
}

export interface InboundCallEvent {
  providerCallId: string;
  from: string;
  to: string;
  /** Provider-specific token needed to answer/reject via a follow-up API call. */
  answerToken: string;
}

/**
 * Audio media frame, normalized to a single encoding.
 *
 * μ-law 8kHz mono is the lowest common denominator across Exotel and Twilio's
 * telephony media streams — both accept and emit it natively, so choosing it
 * here means the media plane never needs a resampling step for the provider
 * boundary itself (STT/TTS providers may still need their own conversion).
 */
export interface AudioFrame {
  payload: Uint8Array;
  encoding: 'mulaw8000';
  /** Provider-assigned sequence number, when available — helps detect drops. */
  sequenceNumber?: number;
}

/**
 * A bidirectional media socket for one call.
 *
 * The media plane's call-session actor owns exactly one of these per active
 * call. `send` pushes synthesized speech to the customer; the frame handler
 * receives their audio for STT. `close` ends the underlying provider
 * connection — used both for normal call end and for a supervisor-initiated
 * transfer to a human.
 */
export interface MediaSocket {
  send(frame: AudioFrame): void;
  onFrame(handler: (frame: AudioFrame) => void): void;
  onClose(handler: (reason: string) => void): void;
  close(): void;
}

export interface TelephonyCapabilities {
  supportsDtmf: boolean;
  supportsCallTransfer: boolean;
  supportsRecording: boolean;
  /** Maximum ring time the provider allows before it errors, in seconds. */
  maxRingSeconds: number;
}

export interface TelephonyProvider {
  readonly name: string;
  readonly capabilities: TelephonyCapabilities;

  placeCall(request: PlaceCallRequest): Promise<CallHandle>;

  /** Registers a handler for inbound calls to a tenant's number. Called once at startup per number. */
  onInboundCall(handler: (event: InboundCallEvent) => Promise<{ accept: boolean }>): void;

  /** Opens the media stream for an already-connected call. */
  attachMediaStream(providerCallId: string): Promise<MediaSocket>;

  /** Ends a call in progress — used for both normal hangup and forced disconnect. */
  hangup(providerCallId: string): Promise<void>;

  /** Verifies a status-callback webhook is genuinely from this provider. */
  verifyWebhookSignature(rawBody: string, signatureHeader: string | null, url: string): boolean;

  parseStatusWebhook(payload: unknown): CallStatusEvent | null;
}

export class TelephonyProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'rate_limit' | 'no_answer' | 'server_error',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'TelephonyProviderError';
  }
}
