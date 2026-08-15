import { describe, it, expect } from 'vitest';
import {
  assessGrounding,
  verifyClaims,
  buildGroundedPrompt,
  formatContext,
  type RetrievedChunk,
} from './retrieval';

/**
 * Grounding tests.
 *
 * These guard the property the product's trustworthiness rests on: the AI must
 * not assert a price, discount, or policy that its knowledge base does not
 * support. A regression here is a legal exposure, not a quality dip.
 */

function chunk(overrides: Partial<RetrievedChunk> = {}): RetrievedChunk {
  return {
    chunkId: 'c1',
    documentId: 'd1',
    title: 'Pricing',
    content: 'The Pro plan costs Rs. 5000 per month with a 14 day free trial.',
    metadata: {},
    score: 0.5,
    similarity: 0.9,
    ...overrides,
  };
}

describe('assessGrounding', () => {
  it('is not grounded when nothing was retrieved', () => {
    const result = assessGrounding([]);
    expect(result.grounded).toBe(false);
    expect(result.reason).toBe('no_results');
    expect(result.confidence).toBe(0);
  });

  it('is grounded above the threshold', () => {
    const result = assessGrounding([chunk({ similarity: 0.85 })], 0.72);
    expect(result.grounded).toBe(true);
    expect(result.reason).toBe('sufficient');
  });

  it('is not grounded below the threshold', () => {
    const result = assessGrounding([chunk({ similarity: 0.4 })], 0.72);
    expect(result.grounded).toBe(false);
    expect(result.reason).toBe('below_threshold');
  });

  it('uses the best chunk, not the average', () => {
    // One strong match among weak ones is still a real answer; averaging would
    // discard it.
    const result = assessGrounding(
      [chunk({ similarity: 0.9 }), chunk({ similarity: 0.2 }), chunk({ similarity: 0.1 })],
      0.72,
    );
    expect(result.grounded).toBe(true);
    expect(result.confidence).toBeCloseTo(0.9);
  });

  it('still returns chunks when below threshold', () => {
    // The AI may use them to ask a better clarifying question even though it
    // may not assert an answer.
    const result = assessGrounding([chunk({ similarity: 0.3 })], 0.72);
    expect(result.chunks).toHaveLength(1);
  });
});

describe('verifyClaims', () => {
  const context = [chunk()];

  it('passes when a price matches the source', () => {
    const result = verifyClaims('The Pro plan is Rs. 5000 per month.', context);
    expect(result.passed).toBe(true);
  });

  it('passes across currency formatting differences', () => {
    // "₹5,000" and "Rs. 5000" are the same number written differently.
    const result = verifyClaims('It costs ₹5,000 monthly.', context);
    expect(result.passed).toBe(true);
  });

  it('catches an invented price', () => {
    const result = verifyClaims('I can do it for Rs. 3500 per month.', context);
    expect(result.passed).toBe(false);
    expect(result.unsupported.join()).toContain('3500');
  });

  it('catches an invented discount', () => {
    const result = verifyClaims('You get 40% off if you sign up today.', context);
    expect(result.passed).toBe(false);
    expect(result.unsupported.join()).toContain('40');
  });

  it('catches an invented trial length', () => {
    const result = verifyClaims('You get a 90 day free trial.', context);
    expect(result.passed).toBe(false);
    expect(result.unsupported.join()).toContain('90');
  });

  it('accepts a trial length that is in the source', () => {
    const result = verifyClaims('There is a 14 day free trial.', context);
    expect(result.passed).toBe(true);
  });

  it('allows prose paraphrasing', () => {
    // Rephrasing is legitimate; only specific figures are checked.
    const result = verifyClaims(
      'Our professional tier is competitively priced and includes a trial period.',
      context,
    );
    expect(result.passed).toBe(true);
  });

  it('deduplicates repeated unsupported claims', () => {
    const result = verifyClaims('Rs. 3500 today, and Rs. 3500 next month.', context);
    expect(result.unsupported).toHaveLength(1);
  });

  it('does not leak state between calls', () => {
    // Module-level /g regexes carry lastIndex; without a reset the second call
    // would silently miss matches.
    const first = verifyClaims('Rs. 9999 offer.', context);
    const second = verifyClaims('Rs. 9999 offer.', context);
    expect(first.unsupported).toEqual(second.unsupported);
  });
});

describe('buildGroundedPrompt', () => {
  const base = 'You are Emma, a friendly and persuasive sales rep for Acme.';

  it('includes sources when grounded', () => {
    const prompt = buildGroundedPrompt({
      basePrompt: base,
      assessment: assessGrounding([chunk({ similarity: 0.9 })]),
    });

    expect(prompt).toContain('Verified information');
    expect(prompt).toContain('Rs. 5000');
    expect(prompt).toContain(base);
  });

  it('constrains the whole instruction when not grounded', () => {
    const prompt = buildGroundedPrompt({
      basePrompt: base,
      assessment: assessGrounding([], 0.72),
    });

    expect(prompt).toContain('you do not have a confident answer');
    expect(prompt).toContain('must not');
    expect(prompt.toLowerCase()).toContain('guess');
  });

  it('marks weak chunks as context-only', () => {
    const prompt = buildGroundedPrompt({
      basePrompt: base,
      assessment: assessGrounding([chunk({ similarity: 0.3 })], 0.72),
    });

    expect(prompt).toContain('do not quote figures');
  });
});

describe('formatContext', () => {
  it('numbers sources so they can be cited', () => {
    const text = formatContext([chunk(), chunk({ chunkId: 'c2', title: 'Refunds' })]);
    expect(text).toContain('[1]');
    expect(text).toContain('[2]');
  });

  it('includes page and heading when known', () => {
    const text = formatContext([
      chunk({ metadata: { page: 4, heading: 'Enterprise pricing' } }),
    ]);
    expect(text).toContain('page 4');
    expect(text).toContain('Enterprise pricing');
  });

  it('returns empty string for no chunks', () => {
    expect(formatContext([])).toBe('');
  });
});
