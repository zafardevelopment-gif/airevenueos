import type { TtsProvider, TtsSynthesizeOptions, AudioChunk, Voice } from './types';
import { TtsProviderError } from './types';

/**
 * Sarvam AI TTS adapter — chosen per the brief for India-focused languages
 * (§2 tech stack). Written against Sarvam's published streaming API;
 * behaviour under real-time cancellation on telephony-quality audio is
 * exactly what the Phase 4 latency spike must confirm.
 *
 * Sarvam's HTTP streaming endpoint returns audio in chunks over a single
 * response body rather than a persistent WebSocket, so cancellation here
 * means aborting the underlying fetch — which Node's fetch honours via
 * AbortSignal, stopping the response stream immediately rather than
 * buffering the rest.
 */
export class SarvamTtsProvider implements TtsProvider {
  readonly name = 'sarvam';

  constructor(private readonly apiKey: string) {}

  async *synthesize(options: TtsSynthesizeOptions): AsyncIterable<AudioChunk> {
    const response = await fetch('https://api.sarvam.ai/text-to-speech/stream', {
      method: 'POST',
      headers: {
        'API-Subscription-Key': this.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: options.text,
        target_language_code: toSarvamLanguageCode(options.language),
        speaker: options.voiceId,
        // 8kHz mulaw matches the telephony leg directly — resampling upstream
        // of the media plane would add latency the budget cannot spare.
        output_audio_codec: 'mulaw',
        sample_rate: 8000,
      }),
      ...(options.signal ? { signal: options.signal } : {}),
    });

    if (!response.ok) {
      throw await this.normalizeError(response);
    }
    if (!response.body) {
      throw new TtsProviderError('Sarvam returned no audio stream.', 'server_error', this.name, true);
    }

    const reader = response.body.getReader();

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          yield { payload: new Uint8Array(0), isLast: true };
          return;
        }
        yield { payload: value, isLast: false };
      }
    } catch (cause) {
      // AbortError from the caller cancelling mid-stream (barge-in) is
      // expected and not a provider failure — propagate it as-is so the
      // caller's own abort handling applies, rather than wrapping it in a
      // TtsProviderError that looks like something went wrong.
      if (cause instanceof Error && cause.name === 'AbortError') {
        throw cause;
      }
      throw new TtsProviderError(
        'Sarvam stream failed mid-synthesis.',
        'server_error',
        this.name,
        true,
      );
    } finally {
      reader.releaseLock();
    }
  }

  async listVoices(language: string): Promise<Voice[]> {
    const response = await fetch(
      `https://api.sarvam.ai/text-to-speech/voices?target_language_code=${toSarvamLanguageCode(language)}`,
      { headers: { 'API-Subscription-Key': this.apiKey } },
    );

    if (!response.ok) {
      throw await this.normalizeError(response);
    }

    const data = (await response.json()) as {
      voices?: { id: string; name: string; gender?: string }[];
    };

    return (data.voices ?? []).map((v) => ({
      id: v.id,
      name: v.name,
      language,
      ...(mapGender(v.gender) && { gender: mapGender(v.gender)! }),
    }));
  }

  private async normalizeError(response: Response): Promise<TtsProviderError> {
    let detail = '';
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      detail = body.error?.message ?? '';
    } catch {
      // Non-JSON error body — classify by status alone.
    }

    if (response.status === 401 || response.status === 403) {
      return new TtsProviderError('Sarvam credentials rejected.', 'auth', this.name, false);
    }
    if (response.status === 429) {
      return new TtsProviderError('Rate limited by Sarvam.', 'rate_limit', this.name, true);
    }
    if (response.status >= 500) {
      return new TtsProviderError('Sarvam is unavailable.', 'server_error', this.name, true);
    }
    return new TtsProviderError(
      detail || `Sarvam request failed (${response.status}).`,
      'invalid_request',
      this.name,
      false,
    );
  }
}

/** Maps an ISO 639-1 code to Sarvam's `<lang>-IN` locale format. */
function toSarvamLanguageCode(language: string): string {
  const known: Record<string, string> = {
    en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN', ta: 'ta-IN',
    te: 'te-IN', kn: 'kn-IN', gu: 'gu-IN', bn: 'bn-IN',
  };
  return known[language] ?? 'en-IN';
}

function mapGender(raw: string | undefined): Voice['gender'] | undefined {
  if (raw === 'male' || raw === 'female') return raw;
  if (raw === 'neutral') return 'neutral';
  return undefined;
}
