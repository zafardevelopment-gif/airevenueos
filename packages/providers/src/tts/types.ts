/**
 * Text-to-speech provider interface.
 *
 * The single property that matters most here is cancellation. Barge-in only
 * works if synthesis can be stopped mid-utterance the instant the customer
 * starts speaking — a TTS call that must run to completion before the next
 * one can start makes natural interruption impossible. Every method here is
 * shaped around that requirement.
 */

export interface TtsSynthesizeOptions {
  text: string;
  voiceId: string;
  language: string;
  /** Output must match what the telephony provider accepts — see AudioFrame. */
  outputEncoding: 'mulaw8000';
  signal?: AbortSignal;
}

export interface AudioChunk {
  payload: Uint8Array;
  /** True on the final chunk of this synthesis call. */
  isLast: boolean;
}

export interface Voice {
  id: string;
  name: string;
  language: string;
  gender?: 'male' | 'female' | 'neutral';
}

export interface TtsProvider {
  readonly name: string;

  /**
   * Streams synthesized audio chunk by chunk.
   *
   * Callers should send the FIRST chunk to the telephony provider as soon as
   * it arrives rather than buffering the whole utterance — this is most of
   * how the 1200ms latency budget is met (architecture doc §5: "stream the
   * LLM into TTS at sentence boundaries"). Cancelling via `options.signal`
   * must stop generation and the async iterable promptly; a provider that
   * cannot honour abort mid-stream is not usable for barge-in and should
   * document that limitation loudly rather than silently finishing anyway.
   */
  synthesize(options: TtsSynthesizeOptions): AsyncIterable<AudioChunk>;

  listVoices(language: string): Promise<Voice[]>;
}

export class TtsProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'auth' | 'invalid_request' | 'rate_limit' | 'server_error',
    readonly provider: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'TtsProviderError';
  }
}
