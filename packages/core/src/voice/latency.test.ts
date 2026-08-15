import { describe, it, expect } from 'vitest';
import { LatencyTracker, summarize, percentile, buildLatencyReport } from './latency';

describe('LatencyTracker', () => {
  it('measures elapsed time between two marks', () => {
    let clock = 0;
    const tracker = new LatencyTracker(() => clock);

    tracker.mark('a');
    clock = 150;
    tracker.mark('b');
    tracker.measure('sttFinalize', 'a', 'b');

    expect(tracker.finish().sttFinalize).toBe(150);
  });

  it('sums multiple stages into a total', () => {
    let clock = 0;
    const tracker = new LatencyTracker(() => clock);

    tracker.mark('t0');
    clock = 100;
    tracker.mark('t1');
    tracker.measure('sttFinalize', 't0', 't1');

    clock = 300;
    tracker.mark('t2');
    tracker.measure('llmFirstToken', 't1', 't2');

    const result = tracker.finish();
    expect(result.total).toBe(300);
  });

  it('throws a clear error when measuring with a missing mark', () => {
    const tracker = new LatencyTracker();
    tracker.mark('only-one');
    expect(() => tracker.measure('retrieval', 'only-one', 'never-marked')).toThrow(
      /missing mark/,
    );
  });

  it('accepts a directly recorded duration from a provider-reported value', () => {
    const tracker = new LatencyTracker();
    tracker.record('ttsFirstAudio', 180);
    expect(tracker.finish().ttsFirstAudio).toBe(180);
  });

  it('never records a negative duration even if marks are out of order', () => {
    let clock = 100;
    const tracker = new LatencyTracker(() => clock);
    tracker.mark('a');
    clock = 50; // clock moved backwards — should not happen, but must not crash
    tracker.mark('b');
    tracker.measure('sttFinalize', 'a', 'b');
    expect(tracker.finish().sttFinalize).toBe(0);
  });
});

describe('summarize', () => {
  it('flags a turn within budget', () => {
    const result = summarize({
      vadEndpointing: 200,
      sttFinalize: 80,
      retrieval: 100,
      llmFirstToken: 400,
      ttsFirstAudio: 150,
      networkJitter: 80,
    });
    expect(result.total).toBe(1010);
    expect(result.withinBudget).toBe(true);
  });

  it('flags a turn that exceeds budget', () => {
    const result = summarize({ llmFirstToken: 1500 });
    expect(result.withinBudget).toBe(false);
  });

  it('identifies the bottleneck stage', () => {
    const result = summarize({ sttFinalize: 100, llmFirstToken: 900, ttsFirstAudio: 150 });
    expect(result.bottleneck).toBe('llmFirstToken');
  });

  it('has no bottleneck when no stages were recorded', () => {
    const result = summarize({});
    expect(result.bottleneck).toBeNull();
    expect(result.total).toBe(0);
  });

  it('skips absent stages rather than treating them as zero-cost errors', () => {
    // Retrieval was skipped because the answer came from memory; total should
    // reflect only the stages that actually ran.
    const result = summarize({ sttFinalize: 100, llmFirstToken: 300 });
    expect(result.total).toBe(400);
    expect(result.retrieval).toBeUndefined();
  });
});

describe('percentile', () => {
  it('returns the exact value for a single sample at any percentile', () => {
    expect(percentile([500], 50)).toBe(500);
    expect(percentile([500], 95)).toBe(500);
  });

  it('returns 0 for an empty sample set', () => {
    expect(percentile([], 95)).toBe(0);
  });

  it('computes p50 as the median for an odd-length sample', () => {
    expect(percentile([100, 200, 300], 50)).toBe(200);
  });

  it('computes p95 correctly on a known distribution', () => {
    // 100 samples, 1..100. p95 (nearest-rank) should be 95.
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(samples, 95)).toBe(95);
  });

  it('p100 returns the maximum', () => {
    expect(percentile([300, 100, 900, 500], 100)).toBe(900);
  });

  it('p0 returns the minimum', () => {
    expect(percentile([300, 100, 900, 500], 0)).toBe(100);
  });

  it('does not mutate the input array', () => {
    const samples = [500, 100, 300];
    const copy = [...samples];
    percentile(samples, 95);
    expect(samples).toEqual(copy);
  });
});

describe('buildLatencyReport', () => {
  it('reports meetsTarget true when p95 is within the 1200ms budget', () => {
    const totals = Array.from({ length: 20 }, () => 900);
    const report = buildLatencyReport(totals);
    expect(report.meetsTarget).toBe(true);
    expect(report.breachRate).toBe(0);
  });

  it('reports meetsTarget false when p95 exceeds budget', () => {
    const totals = Array.from({ length: 20 }, () => 1500);
    const report = buildLatencyReport(totals);
    expect(report.meetsTarget).toBe(false);
    expect(report.breachRate).toBe(1);
  });

  it('computes a partial breach rate for a mixed distribution', () => {
    // This is the exact scenario the Phase 4 spike is meant to catch: mostly
    // fine, but a meaningful tail of slow turns.
    const totals = [...Array(18).fill(900), ...Array(2).fill(1800)];
    const report = buildLatencyReport(totals);
    expect(report.breachRate).toBeCloseTo(0.1, 5);
  });

  it('handles an empty sample set without throwing', () => {
    const report = buildLatencyReport([]);
    expect(report.count).toBe(0);
    expect(report.meetsTarget).toBe(false);
  });
});
