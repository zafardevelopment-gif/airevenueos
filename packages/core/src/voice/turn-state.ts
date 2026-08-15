import { LATENCY_BUDGET_MS } from '@arvo/config';

/**
 * Turn-taking state machine.
 *
 * This is what makes barge-in possible. A voice call is not request/response
 * like WhatsApp — audio flows continuously in both directions, and "whose
 * turn is it" is a real-time state that changes mid-utterance whenever the
 * customer interrupts. Every state transition here corresponds to a concrete
 * action in the media plane: entering `interrupted` is the moment a `clear`
 * frame must be sent to flush buffered TTS audio at the provider (architecture
 * doc §7) — without that frame, already-buffered audio keeps playing for a
 * second or more after the AI has "stopped," which is what makes barge-in feel
 * broken even when the logic here is correct.
 *
 * Deliberately pure: no timers, no I/O. The caller (the media plane's call
 * session actor) drives it with events and reacts to the resulting state,
 * which is what makes every transition here unit-testable without a real
 * audio pipeline.
 */

export type TurnState =
  | 'idle'           // nobody speaking
  | 'customer_speaking'
  | 'processing'     // customer finished; STT finalizing / LLM generating
  | 'ai_speaking'
  | 'interrupted';   // customer spoke while AI was speaking — TTS must stop now

export type TurnEvent =
  | { type: 'speech_started' }        // VAD/STT detected the customer began speaking
  | { type: 'speech_ended' }          // VAD/STT detected the customer stopped
  | { type: 'processing_started' }    // STT finalized, retrieval/LLM now running
  | { type: 'ai_reply_ready' }        // first TTS audio chunk about to play
  | { type: 'ai_reply_finished' };    // TTS stream completed without interruption

export type TurnAction =
  | { type: 'none' }
  | { type: 'start_stt_finalize' }
  | { type: 'start_generation' }
  | { type: 'start_playback' }
  | { type: 'stop_playback_and_clear' }  // → media plane sends the `clear` frame
  | { type: 'discard_generation' };      // an in-flight LLM/TTS call is now moot

export interface TurnTransitionResult {
  state: TurnState;
  action: TurnAction;
}

/**
 * Computes the next state and the action the caller must take.
 *
 * The one subtlety worth stating explicitly: `speech_started` while
 * `ai_speaking` produces BOTH `interrupted` state and a `stop_playback_and_clear`
 * action — state and action are not redundant here. The state governs what
 * the conversation engine does next (discard the reply, start listening); the
 * action governs what the media plane does immediately (stop audio at the
 * provider). Conflating them would make the interruption slower, because the
 * action needs to fire before the state change propagates anywhere else.
 */
export function transition(current: TurnState, event: TurnEvent): TurnTransitionResult {
  switch (current) {
    case 'idle':
      if (event.type === 'speech_started') {
        return { state: 'customer_speaking', action: { type: 'none' } };
      }
      return { state: current, action: { type: 'none' } };

    case 'customer_speaking':
      if (event.type === 'speech_ended') {
        return { state: 'processing', action: { type: 'start_stt_finalize' } };
      }
      // Still speaking — no-op, most turns spend many frames here.
      return { state: current, action: { type: 'none' } };

    case 'processing':
      if (event.type === 'processing_started') {
        return { state: current, action: { type: 'start_generation' } };
      }
      if (event.type === 'ai_reply_ready') {
        return { state: 'ai_speaking', action: { type: 'start_playback' } };
      }
      if (event.type === 'speech_started') {
        // Customer started talking again before the AI ever replied — e.g.
        // they added a clarification. Treat as a fresh utterance; whatever
        // was being generated for the previous one is now stale.
        return { state: 'customer_speaking', action: { type: 'discard_generation' } };
      }
      return { state: current, action: { type: 'none' } };

    case 'ai_speaking':
      if (event.type === 'speech_started') {
        // THE barge-in path. Fires the moment VAD detects the customer's
        // voice, not after any debounce — the perceived responsiveness of
        // interruption handling depends entirely on this being immediate.
        return { state: 'interrupted', action: { type: 'stop_playback_and_clear' } };
      }
      if (event.type === 'ai_reply_finished') {
        return { state: 'idle', action: { type: 'none' } };
      }
      return { state: current, action: { type: 'none' } };

    case 'interrupted':
      if (event.type === 'speech_ended') {
        // The interruption itself is now a customer utterance awaiting reply.
        return { state: 'processing', action: { type: 'start_stt_finalize' } };
      }
      // Already interrupted and they're still talking — stay put.
      return { state: current, action: { type: 'none' } };
  }
}

// ---------------------------------------------------------------------------
// Interruption transcript marking
// ---------------------------------------------------------------------------

/**
 * Trims an AI response to what was actually spoken before interruption.
 *
 * The transcript must record what the customer really heard, not the full
 * text the model generated — a memory or later turn built on the untruncated
 * text would have the AI "remember" saying something it never got to say.
 *
 * `spokenChars` comes from the media plane tracking how much of the TTS
 * stream was flushed to the provider before the `clear` frame — an estimate,
 * since audio playback and text position do not map exactly, but far better
 * than assuming the whole reply was heard.
 */
export function truncateInterruptedReply(
  fullText: string,
  spokenChars: number,
): { spoken: string; wasInterrupted: boolean } {
  if (spokenChars >= fullText.length) {
    return { spoken: fullText, wasInterrupted: false };
  }

  // Trim to the last complete word boundary at or before the cut point —
  // "I understand your conc-" is not what the customer heard as a sentence,
  // and storing a mid-word fragment reads as corrupted data rather than an
  // interruption.
  const truncated = fullText.slice(0, Math.max(0, spokenChars));
  const lastSpace = truncated.lastIndexOf(' ');
  const spoken = lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated;

  return { spoken: spoken.trim(), wasInterrupted: true };
}

// ---------------------------------------------------------------------------
// Silence / endpointing
// ---------------------------------------------------------------------------

/**
 * Decides whether a gap in customer audio should be treated as end-of-turn.
 *
 * Distinct from the STT provider's own endpointing (which some providers
 * offer, per stt/types.ts) — this is a fallback that runs regardless of
 * provider capability, and a ceiling: even if the provider's endpointing is
 * slow or absent, this stops the budget clock from running indefinitely on a
 * customer who trailed off mid-sentence.
 */
export function shouldEndpointOnSilence(silenceDurationMs: number): boolean {
  return silenceDurationMs >= LATENCY_BUDGET_MS.vadEndpointing;
}
