import { describe, it, expect } from 'vitest';
import { detectObjection, findObjectionResponse } from './objections';

describe('detectObjection', () => {
  it('detects a price objection', () => {
    expect(detectObjection("That's too expensive for us")).toBe('price');
  });

  it('detects needing approval', () => {
    expect(detectObjection('I need to check with my manager first')).toBe('needs_approval');
  });

  it('detects an existing competitor', () => {
    expect(detectObjection('We already use a different tool for this')).toBe('using_competitor');
  });

  it('detects a request to call later', () => {
    expect(detectObjection('Can you call me back next week')).toBe('call_later');
  });

  it('detects a demo request framed as an objection', () => {
    expect(detectObjection('I need to see it before deciding')).toBe('needs_demo');
  });

  it('detects a documentation request', () => {
    expect(detectObjection('Can you send me a brochure')).toBe('needs_documentation');
  });

  it('detects a comparison request', () => {
    expect(detectObjection('How is this different compared to your competitor')).toBe(
      'needs_comparison',
    );
  });

  it('detects a trust concern', () => {
    expect(detectObjection('Is this legit? I have never heard of you')).toBe('trust_concern');
  });

  it('returns undefined when nothing matches', () => {
    expect(detectObjection('Sounds great, let\'s move forward')).toBeUndefined();
  });
});

describe('findObjectionResponse', () => {
  const objections = [
    { objection: 'Your product is too expensive', response: 'Let me explain the ROI.' },
    { objection: 'I need my manager to approve this', response: 'Happy to send a summary for them.' },
  ];

  it('finds the tenant\'s own response for a matched category', () => {
    const response = findObjectionResponse('price', objections);
    expect(response).toBe('Let me explain the ROI.');
  });

  it('matches needs_approval to the right entry', () => {
    const response = findObjectionResponse('needs_approval', objections);
    expect(response).toBe('Happy to send a summary for them.');
  });

  it('returns undefined when the tenant has no matching entry', () => {
    const response = findObjectionResponse('trust_concern', objections);
    expect(response).toBeUndefined();
  });

  it('never invents a response — only returns what the tenant wrote', () => {
    const response = findObjectionResponse('price', []);
    expect(response).toBeUndefined();
  });
});
