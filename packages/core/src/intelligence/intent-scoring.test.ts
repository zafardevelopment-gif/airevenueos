import { describe, it, expect } from 'vitest';
import { scoreTurn, updateIntentScore, estimateConversionProbability } from './intent-scoring';

describe('scoreTurn', () => {
  it('detects a pricing question', () => {
    const signals = scoreTurn('What does this cost per month?');
    expect(signals.some((s) => s.label === 'asked about pricing')).toBe(true);
  });

  it('detects a buying-readiness question', () => {
    const signals = scoreTurn('How do I sign up?');
    expect(signals.some((s) => s.label === 'asked how to buy')).toBe(true);
  });

  it('detects an opt-out request as strongly negative', () => {
    const signals = scoreTurn('Please stop calling me, not interested.');
    const total = signals.reduce((sum, s) => sum + s.weight, 0);
    expect(total).toBeLessThan(0);
  });

  it('finds no signals in small talk', () => {
    const signals = scoreTurn('Hi, how are you today?');
    expect(signals).toHaveLength(0);
  });

  it('can find multiple signals in one message', () => {
    const signals = scoreTurn('I need this by next week, what is the price?');
    expect(signals.length).toBeGreaterThanOrEqual(2);
  });
});

describe('updateIntentScore', () => {
  it('increases score on positive signals', () => {
    const result = updateIntentScore(20, [{ label: 'asked about pricing', weight: 15 }]);
    expect(result.score).toBeGreaterThan(20);
  });

  it('decreases score on negative signals', () => {
    const result = updateIntentScore(50, [{ label: 'opt-out', weight: -40 }]);
    expect(result.score).toBeLessThan(50);
  });

  it('clamps to 0 and never goes negative', () => {
    const result = updateIntentScore(10, [{ label: 'opt-out', weight: -40 }]);
    expect(result.score).toBe(0);
  });

  it('clamps to 100', () => {
    const result = updateIntentScore(95, [{ label: 'strong', weight: 50 }]);
    expect(result.score).toBe(100);
  });

  it('decays a stale score toward zero absent new signals', () => {
    const result = updateIntentScore(80, []);
    expect(result.score).toBeLessThan(80);
    expect(result.score).toBeGreaterThan(70); // gentle decay, not a cliff
  });

  it('assigns temperature bands consistently with the score', () => {
    expect(updateIntentScore(0, [{ label: 'x', weight: 80 }]).temperature).toBe('hot');
    expect(updateIntentScore(0, [{ label: 'x', weight: 40 }]).temperature).toBe('warm');
    expect(updateIntentScore(0, [{ label: 'x', weight: 10 }]).temperature).toBe('cold');
  });

  it('a lead who goes quiet eventually cools from hot to warm', () => {
    let score = 85;
    for (let i = 0; i < 10; i++) {
      score = updateIntentScore(score, []).score;
    }
    expect(score).toBeLessThan(70);
  });
});

describe('estimateConversionProbability', () => {
  it('is monotonic with score', () => {
    expect(estimateConversionProbability(20)).toBeLessThan(estimateConversionProbability(80));
  });

  it('returns 0 for a zero score and roughly 1 for a perfect score', () => {
    expect(estimateConversionProbability(0)).toBe(0);
    expect(estimateConversionProbability(100)).toBe(1);
  });
});
