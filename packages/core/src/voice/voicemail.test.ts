import { describe, it, expect } from 'vitest';
import { assessVoicemail, voicemailMessage } from './voicemail';

describe('assessVoicemail', () => {
  it('detects voicemail from a beep tone with high confidence', () => {
    const result = assessVoicemail({ earlyTranscript: '', elapsedSeconds: 2, beepDetected: true });
    expect(result.isVoicemail).toBe(true);
    expect(result.confidence).toBeGreaterThan(0.9);
  });

  it('detects a standard carrier voicemail greeting', () => {
    const result = assessVoicemail({
      earlyTranscript: 'The number you have dialed is currently switched off. Please try again later.',
      elapsedSeconds: 3,
      beepDetected: false,
    });
    expect(result.isVoicemail).toBe(true);
  });

  it('detects a personal voicemail greeting', () => {
    const result = assessVoicemail({
      earlyTranscript: "Hi, you've reached Rohan, I can't take your call right now, please leave a message.",
      elapsedSeconds: 3,
      beepDetected: false,
    });
    expect(result.isVoicemail).toBe(true);
  });

  it('does not flag a human saying hello', () => {
    const result = assessVoicemail({
      earlyTranscript: 'Hello?',
      elapsedSeconds: 1,
      beepDetected: false,
    });
    expect(result.isVoicemail).toBe(false);
  });

  it('does not flag a human asking who is calling', () => {
    const result = assessVoicemail({
      earlyTranscript: "Yeah, who's this?",
      elapsedSeconds: 1,
      beepDetected: false,
    });
    expect(result.isVoicemail).toBe(false);
  });

  it('returns no verdict when there is nothing to go on yet', () => {
    const result = assessVoicemail({ earlyTranscript: '', elapsedSeconds: 0, beepDetected: false });
    expect(result.isVoicemail).toBe(false);
    expect(result.confidence).toBe(0);
  });

  it('flags a long uninterrupted monologue even without a matched phrase', () => {
    // Simulates a voicemail greeting worded in a way that dodges every known
    // pattern but is still clearly a one-sided greeting, not a human reply.
    const result = assessVoicemail({
      earlyTranscript:
        'Thank you for calling our office we are currently unable to answer your call our hours are Monday through Friday nine to five',
      elapsedSeconds: 5,
      beepDetected: false,
    });
    expect(result.isVoicemail).toBe(true);
    expect(result.confidence).toBeLessThan(0.85); // weaker signal than a phrase match
  });

  it('does not flag a short early transcript as a monologue', () => {
    const result = assessVoicemail({
      earlyTranscript: 'Hello, speaking.',
      elapsedSeconds: 5,
      beepDetected: false,
    });
    expect(result.isVoicemail).toBe(false);
  });

  it('a beep overrides everything else, even human-sounding text', () => {
    const result = assessVoicemail({
      earlyTranscript: 'Hello?',
      elapsedSeconds: 1,
      beepDetected: true,
    });
    expect(result.isVoicemail).toBe(true);
  });
});

describe('voicemailMessage', () => {
  it('names the company and does not pitch', () => {
    const message = voicemailMessage('Acme Realty');
    expect(message).toContain('Acme Realty');
    expect(message.toLowerCase()).not.toContain('price');
    expect(message.toLowerCase()).not.toContain('discount');
  });

  it('falls back to English for an unsupported language', () => {
    const message = voicemailMessage('Acme Realty', 'fr');
    expect(message).toContain('Acme Realty');
  });

  it('provides a Hindi variant', () => {
    const message = voicemailMessage('Acme Realty', 'hi');
    expect(message).toContain('Acme Realty');
  });
});
