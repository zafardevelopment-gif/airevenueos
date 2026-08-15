import { describe, it, expect } from 'vitest';
import { chunkText, estimateTokens } from './chunking';

/**
 * Chunking tests.
 *
 * These assert the properties that actually affect retrieval quality — no
 * mid-word splits, headings preserved, overlap present, no runt chunks —
 * rather than exact chunk counts, which are an implementation detail that
 * would make the tests brittle without making them meaningful.
 */

describe('estimateTokens', () => {
  it('scales with length', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('hello world')).toBeGreaterThan(0);
    expect(estimateTokens('a'.repeat(380))).toBeGreaterThan(90);
  });
});

describe('chunkText', () => {
  it('returns nothing for empty input', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n\n  ')).toEqual([]);
  });

  it('keeps short text as a single chunk', () => {
    const chunks = chunkText('Our plan costs 5000 rupees a month.');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain('5000 rupees');
  });

  it('respects the token limit', () => {
    const text = Array.from(
      { length: 40 },
      (_, i) => `This is paragraph ${i} about our product features and pricing.`,
    ).join('\n\n');

    const chunks = chunkText(text, { maxTokens: 100, overlapTokens: 0 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      // Allowance for the block that crosses the boundary.
      expect(chunk.tokenCount).toBeLessThan(160);
    }
  });

  it('never splits mid-word', () => {
    const text = 'supercalifragilistic '.repeat(200);
    const chunks = chunkText(text, { maxTokens: 50, overlapTokens: 0 });

    for (const chunk of chunks) {
      for (const word of chunk.content.split(/\s+/).filter(Boolean)) {
        expect(word).toBe('supercalifragilistic');
      }
    }
  });

  it('attaches the nearest heading to each chunk', () => {
    const text = [
      '# Pricing',
      '',
      'Our starter plan is 5000 rupees per month.',
      '',
      '# Refunds',
      '',
      'We offer a 30 day money back guarantee.',
    ].join('\n');

    const chunks = chunkText(text, { maxTokens: 400 });

    const pricing = chunks.find((c) => c.content.includes('5000'));
    const refunds = chunks.find((c) => c.content.includes('money back'));

    expect(pricing?.metadata.heading).toBe('Pricing');
    expect(refunds?.metadata.heading).toBe('Refunds');
  });

  it('starts a new chunk at a heading so sections do not blend', () => {
    const text = ['# Section A', '', 'Content about A.', '', '# Section B', '', 'Content about B.'].join(
      '\n',
    );

    const chunks = chunkText(text, { maxTokens: 4000 });

    // Both fit in one chunk by size, but blending them would give the
    // embedding two topics.
    expect(chunks.length).toBeGreaterThan(1);
  });

  it('overlaps chunks so boundary-spanning facts survive', () => {
    const text = Array.from(
      { length: 30 },
      (_, i) => `Sentence number ${i} describes an important product detail.`,
    ).join(' ');

    const withOverlap = chunkText(text, { maxTokens: 80, overlapTokens: 30 });
    const withoutOverlap = chunkText(text, { maxTokens: 80, overlapTokens: 0 });

    const overlapChars = withOverlap.reduce((n, c) => n + c.content.length, 0);
    const plainChars = withoutOverlap.reduce((n, c) => n + c.content.length, 0);

    expect(overlapChars).toBeGreaterThan(plainChars);
  });

  it('merges runt chunks forward', () => {
    const text = ['Short.', '', 'Also short.', '', 'A somewhat longer paragraph follows here with more content.'].join(
      '\n',
    );

    const chunks = chunkText(text, { maxTokens: 400, minTokens: 50 });

    // Three tiny paragraphs should not become three near-useless embeddings.
    expect(chunks).toHaveLength(1);
  });

  it('does not split on decimals or common abbreviations', () => {
    const text = 'The plan costs Rs. 4999.50 per month. Dr. Sharma approved it.';
    const chunks = chunkText(text, { maxTokens: 400 });

    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.content).toContain('4999.50');
  });

  it('numbers chunks contiguously from zero', () => {
    const text = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} with content.`).join(
      '\n\n',
    );

    const chunks = chunkText(text, { maxTokens: 60, overlapTokens: 0 });

    chunks.forEach((chunk, i) => {
      expect(chunk.index).toBe(i);
    });
  });

  it('normalizes the stray newlines that PDF extraction produces', () => {
    const text = 'This sentence was\nwrapped across\nthree lines.\n\n\n\nNext paragraph.';
    const chunks = chunkText(text, { maxTokens: 400 });

    expect(chunks[0]?.content).not.toMatch(/\n{3,}/);
  });

  it('carries base metadata onto every chunk', () => {
    const text = Array.from({ length: 20 }, (_, i) => `Paragraph ${i}.`).join('\n\n');
    const chunks = chunkText(text, { maxTokens: 60 }, { url: 'https://example.com/pricing', page: 3 });

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.metadata.url).toBe('https://example.com/pricing');
      expect(chunk.metadata.page).toBe(3);
    }
  });
});
