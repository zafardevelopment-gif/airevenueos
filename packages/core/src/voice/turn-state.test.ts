import { describe, it, expect } from 'vitest';
import {
  transition,
  truncateInterruptedReply,
  shouldEndpointOnSilence,
  type TurnState,
} from './turn-state';

/**
 * Turn-state tests.
 *
 * Barge-in is the single interaction most likely to make voice calls feel
 * broken if mishandled — a customer who interrupts and hears the AI keep
 * talking anyway will hang up. Every path through this state machine is
 * tested, especially the ai_speaking → interrupted transition and its action.
 */

describe('transition', () => {
  it('idle: speech_started begins a customer turn', () => {
    const result = transition('idle', { type: 'speech_started' });
    expect(result).toEqual({ state: 'customer_speaking', action: { type: 'none' } });
  });

  it('idle: ignores unrelated events', () => {
    const result = transition('idle', { type: 'ai_reply_finished' });
    expect(result.state).toBe('idle');
  });

  it('customer_speaking: speech_ended moves to processing and starts finalization', () => {
    const result = transition('customer_speaking', { type: 'speech_ended' });
    expect(result).toEqual({ state: 'processing', action: { type: 'start_stt_finalize' } });
  });

  it('processing: processing_started triggers generation without changing state', () => {
    const result = transition('processing', { type: 'processing_started' });
    expect(result).toEqual({ state: 'processing', action: { type: 'start_generation' } });
  });

  it('processing: ai_reply_ready moves to ai_speaking and starts playback', () => {
    const result = transition('processing', { type: 'ai_reply_ready' });
    expect(result).toEqual({ state: 'ai_speaking', action: { type: 'start_playback' } });
  });

  it('processing: a new utterance before any reply discards the stale generation', () => {
    // Customer adds a clarification before the AI has replied to the first
    // thing they said — whatever is being generated no longer answers the
    // right question.
    const result = transition('processing', { type: 'speech_started' });
    expect(result).toEqual({ state: 'customer_speaking', action: { type: 'discard_generation' } });
  });

  describe('ai_speaking — the barge-in path', () => {
    it('speech_started interrupts immediately and clears playback', () => {
      const result = transition('ai_speaking', { type: 'speech_started' });
      expect(result).toEqual({ state: 'interrupted', action: { type: 'stop_playback_and_clear' } });
    });

    it('ai_reply_finished (uninterrupted) returns to idle', () => {
      const result = transition('ai_speaking', { type: 'ai_reply_finished' });
      expect(result).toEqual({ state: 'idle', action: { type: 'none' } });
    });

    it('does not clear playback on any event except speech_started', () => {
      for (const event of [
        { type: 'speech_ended' as const },
        { type: 'processing_started' as const },
        { type: 'ai_reply_ready' as const },
      ]) {
        const result = transition('ai_speaking', event);
        expect(result.action.type).not.toBe('stop_playback_and_clear');
      }
    });
  });

  it('interrupted: speech_ended treats the interruption as a new utterance', () => {
    const result = transition('interrupted', { type: 'speech_ended' });
    expect(result).toEqual({ state: 'processing', action: { type: 'start_stt_finalize' } });
  });

  it('interrupted: continued speech stays interrupted', () => {
    const result = transition('interrupted', { type: 'speech_started' });
    expect(result.state).toBe('interrupted');
  });

  it('every state has a defined response to every event (no silent crashes)', () => {
    const states: TurnState[] = ['idle', 'customer_speaking', 'processing', 'ai_speaking', 'interrupted'];
    const events = [
      { type: 'speech_started' as const },
      { type: 'speech_ended' as const },
      { type: 'processing_started' as const },
      { type: 'ai_reply_ready' as const },
      { type: 'ai_reply_finished' as const },
    ];

    for (const state of states) {
      for (const event of events) {
        expect(() => transition(state, event)).not.toThrow();
      }
    }
  });

  it('a full happy-path conversation turn reaches idle', () => {
    let state: TurnState = 'idle';
    state = transition(state, { type: 'speech_started' }).state;
    state = transition(state, { type: 'speech_ended' }).state;
    state = transition(state, { type: 'processing_started' }).state;
    state = transition(state, { type: 'ai_reply_ready' }).state;
    state = transition(state, { type: 'ai_reply_finished' }).state;
    expect(state).toBe('idle');
  });

  it('a full interrupted turn returns to processing the interruption', () => {
    let state: TurnState = 'idle';
    state = transition(state, { type: 'speech_started' }).state;
    state = transition(state, { type: 'speech_ended' }).state;
    state = transition(state, { type: 'processing_started' }).state;
    state = transition(state, { type: 'ai_reply_ready' }).state;
    expect(state).toBe('ai_speaking');

    const interrupted = transition(state, { type: 'speech_started' });
    expect(interrupted.state).toBe('interrupted');
    expect(interrupted.action.type).toBe('stop_playback_and_clear');

    state = transition(interrupted.state, { type: 'speech_ended' }).state;
    expect(state).toBe('processing');
  });
});

describe('truncateInterruptedReply', () => {
  it('returns the full text uninterrupted when everything was spoken', () => {
    const result = truncateInterruptedReply('The plan costs five thousand rupees.', 100);
    expect(result).toEqual({ spoken: 'The plan costs five thousand rupees.', wasInterrupted: false });
  });

  it('truncates to the last complete word before the cut point', () => {
    const result = truncateInterruptedReply('I understand your concern about pricing.', 20);
    expect(result.wasInterrupted).toBe(true);
    // Must not end mid-word.
    expect(result.spoken.endsWith(' ') || /\w$/.test(result.spoken)).toBe(true);
    expect(result.spoken).not.toMatch(/\s$/);
  });

  it('never includes a partial word', () => {
    const text = 'The professional plan includes unlimited support.';
    // Cut mid-word inside "professional".
    const cutIndex = text.indexOf('professional') + 6;
    const result = truncateInterruptedReply(text, cutIndex);
    expect(text.slice(0, cutIndex)).not.toBe(result.spoken);
    expect(result.spoken).toBe('The');
  });

  it('handles an interruption at the very start of the reply', () => {
    const result = truncateInterruptedReply('Hello there, this is Emma.', 0);
    expect(result.spoken).toBe('');
    expect(result.wasInterrupted).toBe(true);
  });

  it('handles a cut point past the end of the text as not interrupted', () => {
    const result = truncateInterruptedReply('Short reply.', 9999);
    expect(result.wasInterrupted).toBe(false);
  });
});

describe('shouldEndpointOnSilence', () => {
  it('does not endpoint on a brief pause', () => {
    expect(shouldEndpointOnSilence(50)).toBe(false);
  });

  it('endpoints once the silence exceeds the VAD budget', () => {
    expect(shouldEndpointOnSilence(300)).toBe(true);
  });

  it('endpoints exactly at the budget boundary', () => {
    expect(shouldEndpointOnSilence(250)).toBe(true);
  });
});
