import {
  transition,
  truncateInterruptedReply,
  assessVoicemail,
  voicemailMessage,
  processTurn,
  mergeMemory,
  extractMemory,
  classifySentiment,
  detectObjection,
  LatencyTracker,
  type TurnState,
  type ConversationContext,
  type LeadMemorySnapshot,
  type Turn,
} from '@arvo/core';
import type {
  MediaSocket,
  AudioFrame,
  SttProvider,
  SttSession,
  TtsProvider,
  LlmProvider,
} from '@arvo/providers';
import { providers } from '@arvo/providers';
import { serviceClient } from './internal/service-client';

/**
 * One call, start to finish.
 *
 * This is the object the architecture doc calls "a call session actor" (§2):
 * it owns the telephony media socket, the STT session, the turn-state
 * machine, and the conversation buffer for exactly one call, and holds no
 * cross-call state — which is what lets the media plane scale horizontally
 * by simply running more of these in more processes.
 *
 * It is also where the channel-agnostic conversation engine from Phase 3
 * finally meets a channel with a real-time constraint. `processTurn()` itself
 * is unchanged from the WhatsApp path; everything below is about getting a
 * customer's spoken utterance into that function and its reply back out as
 * audio inside the 1200ms budget, and about handling the two things a
 * request/response channel never has to: interruption and voicemail.
 */

export interface CallSessionConfig {
  tenantId: string;
  conversationId: string;
  employeeId: string;
  leadId: string;
  systemPrompt: string;
  language: string;
  media: MediaSocket;
  stt: SttProvider;
  tts: TtsProvider;
  llm: LlmProvider;
  ttsVoiceId: string;
  companyName: string;
}

const EARLY_CALL_WINDOW_SECONDS = 6;

export class CallSession {
  private state: TurnState = 'idle';
  private sttSession: SttSession | undefined;
  private history: Turn[] = [];
  private memory: LeadMemorySnapshot = { painPoints: [], competitors: [], facts: [] };
  private pendingUtterance = '';
  private callStartedAt = Date.now();
  private voicemailDecided = false;
  private currentTtsAbort: AbortController | undefined;
  private currentReplyText = '';
  private spokenCharBudget = 0;
  private closed = false;

  constructor(private readonly config: CallSessionConfig) {}

  async start(): Promise<void> {
    this.sttSession = await this.config.stt.startSession({
      language: this.config.language,
      sampleRate: 8000,
      encoding: 'mulaw8000',
      interimResults: true,
    });

    this.sttSession.onTranscript((event) => {
      // Errors and unrelated event shapes are deliberately not exhaustively
      // handled here — this is the media plane's inner loop and a stray
      // provider event must never throw and tear down an otherwise-healthy
      // call.
      if (event.type === 'speech_started') {
        this.handleEvent({ type: 'speech_started' });
      } else if (event.type === 'speech_ended') {
        this.handleEvent({ type: 'speech_ended' });
      } else if (event.type === 'final') {
        this.pendingUtterance = `${this.pendingUtterance} ${event.text}`.trim();
      }
      // 'interim' results are not acted on directly here; a production build
      // would use them to speculatively begin retrieval (architecture doc §5)
      // — noted as a follow-up rather than implemented, since it requires
      // cancelling in-flight retrieval on a corrected transcript, which needs
      // its own state to track cleanly.
    });

    this.config.media.onFrame((frame) => this.onAudioFrame(frame));
    this.config.media.onClose((reason) => this.onMediaClosed(reason));
  }

  private onAudioFrame(frame: AudioFrame): void {
    this.sttSession?.pushAudio(frame.payload);
  }

  private handleEvent(event: { type: 'speech_started' } | { type: 'speech_ended' }): void {
    const result = transition(this.state, event);
    this.state = result.state;

    switch (result.action.type) {
      case 'stop_playback_and_clear':
        this.interruptPlayback();
        break;
      case 'start_stt_finalize':
        void this.onUtteranceComplete();
        break;
      case 'discard_generation':
        this.currentTtsAbort?.abort();
        break;
      default:
        break;
    }
  }

  /** Barge-in: stop TTS immediately and flush the provider's audio buffer. */
  private interruptPlayback(): void {
    this.currentTtsAbort?.abort();

    // `MediaSocket` does not expose `clear()` in the provider-agnostic
    // interface (architecture doc §7 notes it is Exotel-specific framing);
    // adapters that support it attach it as an extra method, checked here
    // rather than widening the shared interface for one provider's protocol
    // detail.
    const clearable = this.config.media as MediaSocket & { clear?: () => void };
    clearable.clear?.();

    if (this.currentReplyText) {
      const { spoken, wasInterrupted } = truncateInterruptedReply(
        this.currentReplyText,
        this.spokenCharBudget,
      );
      this.history.push({ role: 'ai', content: spoken });
      void this.persistTurn('ai', spoken, { wasInterrupted });
    }
  }

  private async onUtteranceComplete(): Promise<void> {
    const utterance = this.pendingUtterance.trim();
    this.pendingUtterance = '';
    if (!utterance) return;

    this.history.push({ role: 'customer', content: utterance });
    void this.persistTurn('customer', utterance, {});

    // Voicemail is only assessed in the opening window of the call and only
    // decided once — checking on every utterance after the human has clearly
    // started a real exchange would risk mid-conversation false positives.
    if (!this.voicemailDecided && this.elapsedSeconds() <= EARLY_CALL_WINDOW_SECONDS) {
      const assessment = assessVoicemail({
        earlyTranscript: utterance,
        elapsedSeconds: this.elapsedSeconds(),
        beepDetected: false, // beep detection needs DSP-level tone recognition, not wired to a real detector yet
      });

      if (assessment.confidence >= 0.7) {
        this.voicemailDecided = true;
        if (assessment.isVoicemail) {
          await this.speakAndHangup(voicemailMessage(this.config.companyName, this.config.language));
          return;
        }
      }
    }

    await this.generateAndSpeak(utterance);
  }

  private async generateAndSpeak(incoming: string): Promise<void> {
    const tracker = new LatencyTracker();
    tracker.mark('turn_start');

    const context: ConversationContext = {
      tenantId: this.config.tenantId,
      employeeId: this.config.employeeId,
      leadId: this.config.leadId,
      channel: 'voice',
      systemPrompt: this.config.systemPrompt,
      history: this.history,
      incoming,
      memory: this.memory,
      language: this.config.language,
    };

    const reply = await processTurn(context, {
      llm: this.config.llm,
      retrieve: (query, tenantId) => this.retrieveChunks(query, tenantId),
      classifySentiment,
      detectObjection: (message) => detectObjection(message),
    });

    tracker.mark('generation_done');
    tracker.measure('llmFirstToken', 'turn_start', 'generation_done');

    if (this.state === 'interrupted') {
      // The customer spoke again while this reply was being generated — it
      // is already stale by the time it's ready. Discarding here (rather than
      // speaking over whatever is happening now) is what `discard_generation`
      // exists for; this is the path where it actually matters.
      return;
    }

    this.currentReplyText = reply.content;
    this.spokenCharBudget = 0;
    await this.speak(reply.content, tracker);

    this.history.push({ role: 'ai', content: reply.content });
    void this.persistTurn('ai', reply.content, {
      grounded: reply.grounded,
      groundingScore: reply.groundingScore,
      retrievedChunkIds: reply.retrievedChunkIds,
      // LatencyResult's fields are all known and numeric; stored as jsonb, so
      // the persist helper's looser Record<string, unknown> shape is exactly
      // what the column expects.
      latencyMs: { ...tracker.finish() },
    });

    void this.updateMemory();
  }

  private async speak(text: string, tracker: LatencyTracker): Promise<void> {
    this.currentTtsAbort = new AbortController();
    this.state = transition(this.state, { type: 'processing_started' }).state;

    let firstChunk = true;

    try {
      for await (const chunk of this.config.tts.synthesize({
        text,
        voiceId: this.config.ttsVoiceId,
        language: this.config.language,
        outputEncoding: 'mulaw8000',
        signal: this.currentTtsAbort.signal,
      })) {
        if (firstChunk) {
          tracker.mark('tts_first_chunk');
          tracker.measure('ttsFirstAudio', 'turn_start', 'tts_first_chunk');
          this.state = transition(this.state, { type: 'ai_reply_ready' }).state;
          firstChunk = false;
        }

        if (chunk.isLast) break;

        this.config.media.send({ payload: chunk.payload, encoding: 'mulaw8000' });
        // Approximates spoken position by proportional playback progress —
        // exact audio-to-text alignment needs provider-side word boundaries,
        // which not every TTS provider exposes. Good enough for truncating an
        // interrupted transcript at a reasonable point, not for precise timing.
        this.spokenCharBudget += Math.ceil(text.length / 20);
      }

      if (this.state === 'ai_speaking') {
        this.state = transition(this.state, { type: 'ai_reply_finished' }).state;
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        return; // Expected on barge-in — already handled by interruptPlayback.
      }
      console.error('[call-session] TTS synthesis failed', {
        conversationId: this.config.conversationId,
        cause,
      });
    }
  }

  private async speakAndHangup(message: string): Promise<void> {
    const tracker = new LatencyTracker();
    await this.speak(message, tracker);
    await this.persistTurn('ai', message, {});
    this.config.media.close();
  }

  private async retrieveChunks(query: string, tenantId: string) {
    const embedder = await providers().embedding(tenantId);
    const embedded = await embedder.embed({ input: [query] });
    const vector = embedded.embeddings[0];
    if (!vector) return [];

    const { data: hits } = await serviceClient().rpc('search_kb', {
      p_tenant_id: tenantId,
      p_query: query,
      p_embedding: `[${vector.join(',')}]`,
      p_limit: 6,
    });

    return (hits ?? []).map((hit) => ({
      chunkId: hit.chunk_id,
      documentId: hit.document_id,
      title: hit.title,
      content: hit.content,
      metadata: (hit.metadata as Record<string, unknown>) ?? {},
      score: hit.score,
      similarity: hit.similarity,
    }));
  }

  private async updateMemory(): Promise<void> {
    const llm = this.config.llm;
    const extracted = await extractMemory(
      this.history.map((t, i) => ({ role: t.role, content: t.content, seq: i })),
      { complete: (req) => llm.complete(req) },
    );
    if (!extracted) return;

    this.memory = mergeMemory(this.memory, extracted);

    await serviceClient()
      .from('lead_memory')
      .upsert(
        {
          tenant_id: this.config.tenantId,
          lead_id: this.config.leadId,
          budget: this.memory.budget ?? null,
          decision_maker: this.memory.decisionMaker ?? null,
          pain_points: this.memory.painPoints,
          competitors: this.memory.competitors,
          timeline: this.memory.timeline ?? null,
          facts: this.memory.facts,
        } as never,
        { onConflict: 'lead_id' },
      );
  }

  private async persistTurn(
    role: 'customer' | 'ai',
    content: string,
    extra: {
      wasInterrupted?: boolean;
      grounded?: boolean;
      groundingScore?: number;
      retrievedChunkIds?: string[];
      latencyMs?: Record<string, unknown>;
    },
  ): Promise<void> {
    const seq = this.history.length;
    await serviceClient()
      .from('conversation_turns')
      .insert({
        tenant_id: this.config.tenantId,
        conversation_id: this.config.conversationId,
        seq,
        role,
        content,
        was_interrupted: extra.wasInterrupted ?? false,
        was_grounded: extra.grounded ?? null,
        grounding_score: extra.groundingScore ?? null,
        retrieved_chunk_ids: extra.retrievedChunkIds ?? null,
        latency_ms: extra.latencyMs ?? {},
      } as never);
  }

  private onMediaClosed(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.sttSession?.close();
    console.warn('[call-session] ended', {
      conversationId: this.config.conversationId,
      reason,
      durationSeconds: this.elapsedSeconds(),
    });
  }

  private elapsedSeconds(): number {
    return (Date.now() - this.callStartedAt) / 1000;
  }
}
