import { describe, it, expect } from 'vitest';
import { mergeMemory } from './memory';
import type { LeadMemorySnapshot } from './engine';

/**
 * Merge tests.
 *
 * These guard "never re-ask a known answer" — the property that makes the
 * memory feature worth having. A regression here means the AI forgets a
 * competitor mentioned two calls ago, or discards a refined budget in favour
 * of a stale one.
 */

function emptyMemory(): LeadMemorySnapshot {
  return { painPoints: [], competitors: [], facts: [] };
}

describe('mergeMemory', () => {
  it('adopts a new scalar fact when none existed', () => {
    const result = mergeMemory(emptyMemory(), {
      budget: '50 lakhs',
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [],
    });
    expect(result.budget).toBe('50 lakhs');
  });

  it('lets a newly stated budget supersede an older one', () => {
    const existing: LeadMemorySnapshot = { ...emptyMemory(), budget: '30 lakhs' };
    const result = mergeMemory(existing, {
      budget: '50 lakhs',
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [],
    });
    // The AI should quote the customer's most recent figure, not an earlier one.
    expect(result.budget).toBe('50 lakhs');
  });

  it('keeps the existing scalar when this conversation said nothing new', () => {
    const existing: LeadMemorySnapshot = { ...emptyMemory(), budget: '30 lakhs' };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [],
    });
    // Silence must not erase what was already known — this is the core
    // "never re-ask" guarantee.
    expect(result.budget).toBe('30 lakhs');
  });

  it('unions pain points rather than replacing them', () => {
    const existing: LeadMemorySnapshot = { ...emptyMemory(), painPoints: ['slow support'] };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: ['manual reporting'],
      competitors: [],
      facts: [],
    });
    expect(result.painPoints).toEqual(['slow support', 'manual reporting']);
  });

  it('unions competitors across calls', () => {
    const existing: LeadMemorySnapshot = { ...emptyMemory(), competitors: ['Housing.com'] };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: ['99acres'],
      facts: [],
    });
    // A competitor mentioned two calls ago is still relevant — dropping it
    // would mean the AI re-asks or contradicts itself.
    expect(result.competitors).toContain('Housing.com');
    expect(result.competitors).toContain('99acres');
  });

  it('deduplicates case-insensitively', () => {
    const existing: LeadMemorySnapshot = { ...emptyMemory(), competitors: ['Housing.com'] };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: ['housing.com'],
      facts: [],
    });
    expect(result.competitors).toHaveLength(1);
  });

  it('keeps the higher-confidence fact when keys collide', () => {
    const existing: LeadMemorySnapshot = {
      ...emptyMemory(),
      facts: [{ key: 'preferred_language', value: 'Hindi', confidence: 0.5 }],
    };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [{ key: 'preferred_language', value: 'English', confidence: 0.95 }],
    });
    expect(result.facts.find((f) => f.key === 'preferred_language')?.value).toBe('English');
  });

  it('does not overwrite a confident fact with a weaker guess', () => {
    const existing: LeadMemorySnapshot = {
      ...emptyMemory(),
      facts: [{ key: 'company_size', value: '50-100 employees', confidence: 0.9 }],
    };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [{ key: 'company_size', value: 'small team', confidence: 0.3 }],
    });
    expect(result.facts.find((f) => f.key === 'company_size')?.value).toBe(
      '50-100 employees',
    );
  });

  it('preserves the existing summary — extraction never regenerates it here', () => {
    const existing: LeadMemorySnapshot = { ...emptyMemory(), summary: 'Interested buyer.' };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [],
    });
    expect(result.summary).toBe('Interested buyer.');
  });

  it('adds new facts alongside preserved ones', () => {
    const existing: LeadMemorySnapshot = {
      ...emptyMemory(),
      facts: [{ key: 'timeline_urgency', value: 'this quarter', confidence: 0.8 }],
    };
    const result = mergeMemory(existing, {
      budget: null,
      decisionMaker: null,
      timeline: null,
      painPoints: [],
      competitors: [],
      facts: [{ key: 'preferred_contact', value: 'WhatsApp', confidence: 1 }],
    });
    expect(result.facts).toHaveLength(2);
  });
});
