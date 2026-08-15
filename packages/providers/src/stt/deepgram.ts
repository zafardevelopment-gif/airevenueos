import { WebSocket } from 'ws';
import type { SttProvider, SttStreamOptions, SttSession, TranscriptEvent } from './types';

/**
 * Deepgram streaming STT adapter.
 *
 * Connects to Deepgram's live transcription WebSocket API. Like the Exotel
 * adapter, this is written against Deepgram's published API and is
 * structurally complete, but real-world behaviour — exact interim-result
 * cadence, endpointing accuracy on telephony-quality audio, reconnect
 * behaviour under packet loss — is exactly what the Phase 4 latency spike
 * needs to confirm against a live account before this is trusted in the
 * 1200ms budget.
 */
export class DeepgramSttProvider implements SttProvider {
  readonly name = 'deepgram';

  constructor(private readonly apiKey: string) {}

  async startSession(options: SttStreamOptions): Promise<SttSession> {
    const params = new URLSearchParams({
      language: options.language,
      sample_rate: String(options.sampleRate),
      encoding: options.encoding === 'mulaw8000' ? 'mulaw' : 'linear16',
      channels: '1',
      interim_results: String(options.interimResults),
      // Deepgram's own endpointing — a secondary signal alongside our own VAD
      // in the turn-taking state machine, since it has access to acoustic
      // features (not just transcript arrival timing) we do not.
      endpointing: '300',
      punctuate: 'true',
      model: 'nova-2-phonecall', // tuned for telephony-band audio specifically
    });

    const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${params}`, {
      headers: { Authorization: `Token ${this.apiKey}` },
    });

    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', (err: Error) => reject(err));
    });

    return new DeepgramSttSession(ws);
  }
}

class DeepgramSttSession implements SttSession {
  private handler: ((event: TranscriptEvent) => void) | undefined;
  private speaking = false;

  constructor(private readonly ws: WebSocket) {
    this.ws.on('message', (raw: Buffer) => this.handleMessage(raw));
    this.ws.on('error', (err: Error) => {
      this.handler?.({ type: 'error', message: err.message });
    });
  }

  pushAudio(frame: Uint8Array): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(frame);
    }
  }

  onTranscript(handler: (event: TranscriptEvent) => void): void {
    this.handler = handler;
  }

  close(): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      // Deepgram expects an explicit close frame to flush any final result
      // rather than just severing the socket.
      this.ws.send(JSON.stringify({ type: 'CloseStream' }));
    }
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

    if (body.type === 'SpeechStarted' && !this.speaking) {
      this.speaking = true;
      this.handler?.({ type: 'speech_started' });
      return;
    }

    if (body.type !== 'Results') return;

    const channel = body.channel as
      | { alternatives?: { transcript?: string; confidence?: number }[] }
      | undefined;
    const alternative = channel?.alternatives?.[0];
    const text = alternative?.transcript;
    if (typeof text !== 'string' || !text.trim()) return;

    const confidence = typeof alternative?.confidence === 'number' ? alternative.confidence : 0;
    const isFinal = body.is_final === true;
    const speechFinal = body.speech_final === true;

    if (isFinal) {
      this.handler?.({
        type: 'final',
        text,
        confidence,
        durationMs: typeof body.duration === 'number' ? body.duration * 1000 : 0,
      });
      if (speechFinal && this.speaking) {
        this.speaking = false;
        this.handler?.({ type: 'speech_ended' });
      }
    } else {
      this.handler?.({ type: 'interim', text, confidence });
    }
  }
}
