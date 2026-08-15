import { LATENCY_BUDGET_MS } from '@arvo/config';

/**
 * Voice latency tracking.
 *
 * The architecture doc's entire Phase 4 latency budget (§5) is a target, not
 * a guarantee — this module is what turns it into a measured, monitored
 * number instead of an assumption. Every turn's stage timings are recorded on
 * `conversation_turns.latency_ms` (migration 0012); this module computes the
 * per-turn total and the aggregate percentiles that tell us whether the
 * budget is actually being met in production, not just in the spike.
 *
 * This is also the artifact the Phase 4 latency spike produces: run a stage
 * timer through a handful of real calls, and `percentile(samples, 95)` is the
 * number that answers "did we hit ≤1200ms p95."
 */

export interface StageTimings {
  vadEndpointing?: number;
  sttFinalize?: number;
  retrieval?: number;
  llmFirstToken?: number;
  ttsFirstAudio?: number;
  networkJitter?: number;
}

export interface LatencyResult extends StageTimings {
  total: number;
  withinBudget: boolean;
  /** The single stage consuming the largest share of the turn — where to look first when a turn is slow. */
  bottleneck: keyof StageTimings | null;
}

/**
 * Tracks stage boundaries for a single turn and computes the total.
 *
 * A stage that never reports (e.g. `retrieval` skipped because the answer
 * came straight from memory) is simply absent from the total rather than
 * defaulting to zero-cost or throwing — the pipeline is allowed to skip
 * stages that do not apply to a given turn.
 */
export class LatencyTracker {
  private readonly marks = new Map<string, number>();
  private readonly stages: Partial<Record<keyof StageTimings, number>> = {};

  constructor(private readonly now: () => number = () => performance.now()) {}

  mark(label: string): void {
    this.marks.set(label, this.now());
  }

  /** Records the elapsed time between two previously set marks as a named stage. */
  measure(stage: keyof StageTimings, fromLabel: string, toLabel: string): void {
    const from = this.marks.get(fromLabel);
    const to = this.marks.get(toLabel);
    if (from === undefined || to === undefined) {
      throw new Error(
        `Cannot measure "${stage}": missing mark ("${fromLabel}" or "${toLabel}"). ` +
          `Call mark() for both before measure().`,
      );
    }
    this.stages[stage] = Math.max(0, to - from);
  }

  /** Records a stage duration directly, when the caller already has it (e.g. from a provider's own reported latency). */
  record(stage: keyof StageTimings, durationMs: number): void {
    this.stages[stage] = Math.max(0, durationMs);
  }

  finish(): LatencyResult {
    return summarize(this.stages);
  }
}

export function summarize(stages: StageTimings): LatencyResult {
  const entries = Object.entries(stages) as [keyof StageTimings, number | undefined][];

  let total = 0;
  let bottleneck: keyof StageTimings | null = null;
  let bottleneckValue = -1;

  for (const [key, value] of entries) {
    if (value === undefined) continue;
    total += value;
    if (value > bottleneckValue) {
      bottleneck = key;
      bottleneckValue = value;
    }
  }

  return {
    ...stages,
    total,
    withinBudget: total <= LATENCY_BUDGET_MS.total,
    bottleneck,
  };
}

// ---------------------------------------------------------------------------
// Aggregate percentiles
// ---------------------------------------------------------------------------

/**
 * Nearest-rank percentile over a set of turn totals.
 *
 * This is the exact function the Phase 4 spike (roadmap: "prove ≤1200ms p95")
 * runs against real call samples to decide whether the pipeline is viable
 * before the rest of the phase proceeds.
 */
export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) return 0;
  if (p <= 0) return Math.min(...samples);
  if (p >= 100) return Math.max(...samples);

  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(rank, sorted.length) - 1]!;
}

export interface LatencyReport {
  count: number;
  p50: number;
  p95: number;
  p99: number;
  meetsTarget: boolean;
  breachRate: number;
}

/** Summarizes a batch of turn latencies — what a dashboard or the spike's own report renders. */
export function buildLatencyReport(totals: number[]): LatencyReport {
  if (totals.length === 0) {
    return { count: 0, p50: 0, p95: 0, p99: 0, meetsTarget: false, breachRate: 0 };
  }

  const p95 = percentile(totals, 95);
  const breaches = totals.filter((t) => t > LATENCY_BUDGET_MS.total).length;

  return {
    count: totals.length,
    p50: percentile(totals, 50),
    p95,
    p99: percentile(totals, 99),
    meetsTarget: p95 <= LATENCY_BUDGET_MS.total,
    breachRate: breaches / totals.length,
  };
}
