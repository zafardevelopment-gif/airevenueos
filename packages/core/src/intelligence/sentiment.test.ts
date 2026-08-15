import { describe, it, expect } from 'vitest';
import { classifySentiment } from './sentiment';

describe('classifySentiment', () => {
  it('detects anger', () => {
    expect(classifySentiment('This is ridiculous, stop calling me')).toBe('angry');
  });

  it('detects confusion', () => {
    expect(classifySentiment("I don't understand what you mean")).toBe('confused');
  });

  it('detects being busy', () => {
    expect(classifySentiment("I'm in a meeting, can you call back later")).toBe('busy');
  });

  it('detects excitement', () => {
    expect(classifySentiment('This is exactly what I need, love it')).toBe('excited');
  });

  it('detects plain happiness', () => {
    expect(classifySentiment('Thanks, sounds good')).toBe('happy');
  });

  it('detects interest', () => {
    expect(classifySentiment('Tell me more about the pricing')).toBe('interested');
  });

  it('defaults to neutral for ambiguous text', () => {
    expect(classifySentiment('Okay')).toBe('neutral');
  });

  it('prioritizes anger over a coincidental positive word', () => {
    // "this is annoying" should read as angry even if a milder rule might
    // otherwise match a fragment of the sentence.
    expect(classifySentiment('This is unacceptable, I want a refund')).toBe('angry');
  });
});
