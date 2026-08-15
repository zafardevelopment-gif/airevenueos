import { describe, it, expect } from 'vitest';
import { checkEscalationTriggers, validateToolArguments } from './tools';

describe('checkEscalationTriggers', () => {
  it('escalates once intent crosses the threshold', () => {
    const result = checkEscalationTriggers({ intentScore: 90, customerMessage: 'ok great' });
    expect(result.shouldEscalate).toBe(true);
    expect(result.reason).toBe('intent_threshold');
  });

  it('does not escalate just below the threshold', () => {
    const result = checkEscalationTriggers({ intentScore: 89, customerMessage: 'sounds good' });
    expect(result.shouldEscalate).toBe(false);
  });

  it('escalates on an explicit request for a human', () => {
    const result = checkEscalationTriggers({
      intentScore: 20,
      customerMessage: 'can I speak to a real person please',
    });
    expect(result.shouldEscalate).toBe(true);
    expect(result.reason).toBe('explicit_request');
  });

  it('recognizes several phrasings of the same request', () => {
    for (const message of [
      'connect me with an agent',
      'I want to talk to a manager',
      'let me speak with someone',
    ]) {
      expect(checkEscalationTriggers({ intentScore: 0, customerMessage: message }).shouldEscalate).toBe(
        true,
      );
    }
  });

  it('does not false-positive on unrelated use of "person"', () => {
    const result = checkEscalationTriggers({
      intentScore: 20,
      customerMessage: 'is this apartment good for a single person',
    });
    expect(result.shouldEscalate).toBe(false);
  });

  it('escalates on detected anger regardless of intent', () => {
    const result = checkEscalationTriggers({
      intentScore: 10,
      customerMessage: 'this is ridiculous',
      sentiment: 'angry',
    });
    expect(result.shouldEscalate).toBe(true);
    expect(result.reason).toBe('frustration');
  });

  it('intent threshold takes priority when multiple triggers fire', () => {
    const result = checkEscalationTriggers({
      intentScore: 95,
      customerMessage: 'this is ridiculous',
      sentiment: 'angry',
    });
    expect(result.reason).toBe('intent_threshold');
  });
});

describe('validateToolArguments', () => {
  it('accepts a well-formed book_meeting call', () => {
    const result = validateToolArguments('book_meeting', {
      proposedTimes: ['2026-08-01T10:00:00Z'],
    });
    expect(result.valid).toBe(true);
  });

  it('rejects book_meeting with no times', () => {
    const result = validateToolArguments('book_meeting', { proposedTimes: [] });
    expect(result.valid).toBe(false);
  });

  it('rejects book_meeting with an invalid date string', () => {
    const result = validateToolArguments('book_meeting', {
      proposedTimes: ['whenever works'],
    });
    expect(result.valid).toBe(false);
  });

  it('rejects an email with no body', () => {
    const result = validateToolArguments('send_email', { subject: 'Hi' });
    expect(result.valid).toBe(false);
  });

  it('accepts a well-formed escalation', () => {
    const result = validateToolArguments('escalate_to_human', {
      reason: 'Customer asked for pricing above what I can quote',
      summary: 'Discussed enterprise plan, needs custom pricing.',
    });
    expect(result.valid).toBe(true);
  });

  it('rejects an unknown tool name', () => {
    const result = validateToolArguments('delete_database', {});
    expect(result.valid).toBe(false);
  });

  it('rejects schedule_followup with an unparsable date', () => {
    const result = validateToolArguments('schedule_followup', {
      followUpAt: 'next tuesday-ish',
      reason: 'wants time to think',
    });
    expect(result.valid).toBe(false);
  });
});
