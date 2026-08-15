/**
 * Speech-to-text provider interface.
 *
 * Streaming-only — a batch "send full audio, get a transcript back" API has
 * no place in a voice pipeline with a 1200ms turn budget. Every method here
 * is designed around the fact that interim results arrive continuously and
 * the caller must act on them before the utterance is even finished.
 */

export interface SttStreamOptions {
  language: string;
  /** Sample rate of the audio being sent — must match what the telephony provider emits. */
  sampleRate: number;
  encoding: 'mulaw8000' | 'linear16';
  /**
   * Enables the provider's own voice-activity/endpointing signal, when
   * available. Distinct from our own VAD in the turn-taking state machine —
   * some providers' endpointing is more accurate because it has access to
   * the raw audio stream directly, not just interim transcript timing.
   */
  interimResults: boolean;
}

export type TranscriptEvent =
  | { type: 'interim'; text: string; confidence: number }
  | { type: 'final'; text: string; confidence: number; durationMs: number }
  | { type: 'speech_started' }
  | { type: 'speech_ended' }
  | { type: 'error'; message: string };

/**
 * One STT session, bound to one call for its duration.
 *
 * `pushAudio` is fire-and-forget by design — awaiting a network round-trip
 * per audio chunk would itself blow the latency budget. Results arrive
 * asynchronously through the event handler.
 */
export interface SttSession {
  pushAudio(frame: Uint8Array): void;
  onTranscript(handler: (event: TranscriptEvent) => void): void;
  close(): void;
}

export interface SttProvider {
  readonly name: string;
  startSession(options: SttStreamOptions): Promise<SttSession>;
}

export class SttProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'connection_lost' | 'server_error',
    readonly provider: string,
  ) {
    super(message);
    this.name = 'SttProviderError';
  }
}
