import { describe, it, expect } from 'vitest';
import {
  analyzeObjectionTrends,
  analyzeBestCallTimes,
  calculateGroundingRates,
  analyzeLostReasons,
  evaluateAbTest,
  type ConversationOutcomeRecord,
  type CallOutcomeRecord,
  type TurnRecord,
} from './insights';

function conv(
  objections: (string | null)[],
  outcome: string | null,
): ConversationOutcomeRecord {
  return {
    outcome,
    startedAt: new Date(),
    turns: objections.map((o) => ({
      role: 'customer',
      detectedObjection: o,
      sentiment: null,
      wasGrounded: null,
    })),
  };
}

describe('analyzeObjectionTrends', () => {
  it('excludes objections below the minimum sample size', () => {
    const conversations = Array.from({ length: 3 }, () => conv(['price'], 'won'));
    expect(analyzeObjectionTrends(conversations, 5)).toHaveLength(0);
  });

  it('includes an objection once it meets the sample threshold', () => {
    const conversations = Array.from({ length: 5 }, () => conv(['price'], 'won'));
    const result = analyzeObjectionTrends(conversations, 5);
    expect(result).toHaveLength(1);
    expect(result[0]?.count).toBe(5);
  });

  it('computes the associated loss rate correctly', () => {
    const conversations = [
      ...Array.from({ length: 3 }, () => conv(['price'], 'lost')),
      ...Array.from({ length: 2 }, () => conv(['price'], 'won')),
    ];
    const result = analyzeObjectionTrends(conversations, 5);
    expect(result[0]?.associatedLossRate).toBeCloseTo(0.6, 5);
  });

  it('counts an objection once per conversation even if raised multiple times', () => {
    const conversations = Array.from({ length: 5 }, () => conv(['price', 'price'], 'won'));
    const result = analyzeObjectionTrends(conversations, 5);
    expect(result[0]?.count).toBe(5);
  });

  it('sorts by frequency descending', () => {
    const conversations = [
      ...Array.from({ length: 10 }, () => conv(['price'], 'won')),
      ...Array.from({ length: 6 }, () => conv(['needs_approval'], 'won')),
    ];
    const result = analyzeObjectionTrends(conversations, 5);
    expect(result[0]?.objection).toBe('price');
    expect(result[1]?.objection).toBe('needs_approval');
  });

  it('treats "not_interested" as a lost outcome', () => {
    const conversations = Array.from({ length: 5 }, () => conv(['price'], 'not_interested'));
    const result = analyzeObjectionTrends(conversations, 5);
    expect(result[0]?.associatedLossRate).toBe(1);
  });
});

describe('analyzeBestCallTimes', () => {
  function callAt(hour: number, day: number, connected: boolean): CallOutcomeRecord {
    const date = new Date('2026-07-27T00:00:00'); // a Monday
    date.setDate(date.getDate() + ((day - date.getDay() + 7) % 7));
    date.setHours(hour, 0, 0, 0);
    return { startedAt: date, connected };
  }

  it('excludes slots below the minimum sample size', () => {
    const calls = Array.from({ length: 5 }, () => callAt(10, 1, true));
    expect(analyzeBestCallTimes(calls, 10)).toHaveLength(0);
  });

  it('computes connect rate per slot', () => {
    const calls = [
      ...Array.from({ length: 8 }, () => callAt(10, 1, true)),
      ...Array.from({ length: 2 }, () => callAt(10, 1, false)),
    ];
    const result = analyzeBestCallTimes(calls, 10);
    expect(result[0]?.connectRate).toBeCloseTo(0.8, 5);
  });

  it('sorts the best connect rate first', () => {
    const calls = [
      ...Array.from({ length: 10 }, () => callAt(10, 1, true)), // 100%
      ...Array.from({ length: 10 }, () => callAt(15, 1, false)), // 0%
    ];
    const result = analyzeBestCallTimes(calls, 10);
    expect(result[0]?.hourOfDay).toBe(10);
    expect(result[0]?.connectRate).toBe(1);
  });
});

describe('calculateGroundingRates', () => {
  function turn(role: string, wasGrounded: boolean | null): TurnRecord {
    return { role, detectedObjection: null, sentiment: null, wasGrounded };
  }

  it('computes the grounded share of AI turns only', () => {
    const turnsByEmployee = new Map([
      ['emp-1', [turn('customer', null), turn('ai', true), turn('ai', true), turn('ai', false)]],
    ]);
    const result = calculateGroundingRates(turnsByEmployee);
    expect(result[0]?.totalTurns).toBe(3);
    expect(result[0]?.rate).toBeCloseTo(2 / 3, 5);
  });

  it('excludes an employee with no scored AI turns', () => {
    const turnsByEmployee = new Map([['emp-1', [turn('customer', null)]]]);
    expect(calculateGroundingRates(turnsByEmployee)).toHaveLength(0);
  });

  it('sorts worst grounding rate first', () => {
    const turnsByEmployee = new Map([
      ['good', [turn('ai', true), turn('ai', true)]],
      ['bad', [turn('ai', false), turn('ai', true)]],
    ]);
    const result = calculateGroundingRates(turnsByEmployee);
    expect(result[0]?.employeeId).toBe('bad');
  });
});

describe('analyzeLostReasons', () => {
  it('returns an empty array when no deals have a reason', () => {
    expect(analyzeLostReasons([{ lostReason: null }, { lostReason: '' }])).toHaveLength(0);
  });

  it('groups and counts identical reasons', () => {
    const result = analyzeLostReasons([
      { lostReason: 'Too expensive' },
      { lostReason: 'Too expensive' },
      { lostReason: 'Went with competitor' },
    ]);
    expect(result[0]?.reason).toBe('Too expensive');
    expect(result[0]?.count).toBe(2);
  });

  it('computes share relative to deals with a reason, not all deals', () => {
    const result = analyzeLostReasons([
      { lostReason: 'Too expensive' },
      { lostReason: 'Too expensive' },
      { lostReason: null },
    ]);
    expect(result[0]?.share).toBe(1);
  });
});

describe('evaluateAbTest', () => {
  it('is inconclusive below the minimum sample size', () => {
    const result = evaluateAbTest(
      { variantAConversions: 5, variantATotal: 10, variantBConversions: 2, variantBTotal: 10 },
      30,
    );
    expect(result.winner).toBe('inconclusive');
    expect(result.hasSufficientSample).toBe(false);
  });

  it('picks variant A when it meaningfully outperforms', () => {
    const result = evaluateAbTest({
      variantAConversions: 20,
      variantATotal: 50,
      variantBConversions: 10,
      variantBTotal: 50,
    });
    expect(result.winner).toBe('a');
  });

  it('picks variant B when it meaningfully outperforms', () => {
    const result = evaluateAbTest({
      variantAConversions: 10,
      variantATotal: 50,
      variantBConversions: 20,
      variantBTotal: 50,
    });
    expect(result.winner).toBe('b');
  });

  it('is inconclusive when the gap is within noise, even with sufficient sample', () => {
    const result = evaluateAbTest({
      variantAConversions: 25,
      variantATotal: 50,
      variantBConversions: 26,
      variantBTotal: 50,
    });
    expect(result.winner).toBe('inconclusive');
    expect(result.hasSufficientSample).toBe(true);
  });

  it('handles a variant with zero total without dividing by zero', () => {
    const result = evaluateAbTest({
      variantAConversions: 0,
      variantATotal: 0,
      variantBConversions: 10,
      variantBTotal: 30,
    });
    expect(result.variantARate).toBe(0);
    expect(Number.isFinite(result.variantARate)).toBe(true);
  });
});
