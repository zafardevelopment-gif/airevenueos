/**
 * AI insights engine.
 *
 * Turns raw conversation data into the analysis brief §7.15 asks for: why a
 * sale succeeded or failed, common objections, best-performing responses. As
 * with intent scoring and sentiment, this is rule-based aggregation over
 * structured signals already captured on every turn (detected_objection,
 * was_grounded, sentiment) — not a second LLM pass over transcripts, both for
 * cost and because these are the same auditability requirements every other
 * intelligence module in this codebase already has.
 *
 * Every function here PRODUCES a suggestion; none of them apply anything.
 * The brief is explicit that human approval is required before any live
 * prompt change — this module's output is written to `ai_insights` with
 * `status = 'new'`, and only a human clicking "approve" in the UI (which
 * calls `app.publish_prompt_version`) makes anything live.
 */

export interface TurnRecord {
  role: string;
  detectedObjection: string | null;
  sentiment: string | null;
  wasGrounded: boolean | null;
}

export interface ConversationOutcomeRecord {
  outcome: string | null;
  turns: TurnRecord[];
  startedAt: Date;
}

// ---------------------------------------------------------------------------
// Objection trends
// ---------------------------------------------------------------------------

export interface ObjectionTrend {
  objection: string;
  count: number;
  /** Share of conversations raising this objection that did NOT end in a won outcome. */
  associatedLossRate: number;
}

/**
 * Ranks objections by frequency and how often they precede a lost deal.
 *
 * The loss-rate association is deliberately not causal language ("this
 * objection loses deals") — it is a correlation surfaced for a human to
 * investigate, which is exactly why this produces an `ai_insights` row for
 * review rather than an automatic action.
 */
export function analyzeObjectionTrends(
  conversations: ConversationOutcomeRecord[],
  minSampleSize = 5,
): ObjectionTrend[] {
  const counts = new Map<string, { total: number; lost: number }>();

  for (const conv of conversations) {
    const objections = new Set(
      conv.turns.map((t) => t.detectedObjection).filter((o): o is string => Boolean(o)),
    );
    const wasLost = conv.outcome === 'not_interested' || conv.outcome === 'lost';

    for (const objection of objections) {
      const entry = counts.get(objection) ?? { total: 0, lost: 0 };
      entry.total += 1;
      if (wasLost) entry.lost += 1;
      counts.set(objection, entry);
    }
  }

  return [...counts.entries()]
    .filter(([, stats]) => stats.total >= minSampleSize)
    .map(([objection, stats]) => ({
      objection,
      count: stats.total,
      associatedLossRate: stats.lost / stats.total,
    }))
    .sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------------------
// Best call time
// ---------------------------------------------------------------------------

export interface CallTimeSlot {
  hourOfDay: number;
  dayOfWeek: number; // 0 = Sunday
  attempts: number;
  connected: number;
  connectRate: number;
}

export interface CallOutcomeRecord {
  startedAt: Date;
  connected: boolean;
}

/**
 * Finds the hour-of-day / day-of-week combinations with the best connect
 * rate, so the campaign builder's schedule can be informed by actual data
 * rather than a default guess of "9am–7pm."
 */
export function analyzeBestCallTimes(
  calls: CallOutcomeRecord[],
  minSampleSize = 10,
): CallTimeSlot[] {
  const slots = new Map<string, { attempts: number; connected: number; hour: number; day: number }>();

  for (const call of calls) {
    const hour = call.startedAt.getHours();
    const day = call.startedAt.getDay();
    const key = `${day}-${hour}`;

    const slot = slots.get(key) ?? { attempts: 0, connected: 0, hour, day };
    slot.attempts += 1;
    if (call.connected) slot.connected += 1;
    slots.set(key, slot);
  }

  return [...slots.values()]
    .filter((s) => s.attempts >= minSampleSize)
    .map((s) => ({
      hourOfDay: s.hour,
      dayOfWeek: s.day,
      attempts: s.attempts,
      connected: s.connected,
      connectRate: s.connected / s.attempts,
    }))
    .sort((a, b) => b.connectRate - a.connectRate);
}

// ---------------------------------------------------------------------------
// Grounding rate — the per-employee trust metric
// ---------------------------------------------------------------------------

export interface GroundingRateResult {
  employeeId: string;
  totalTurns: number;
  groundedTurns: number;
  rate: number;
}

/**
 * The number the architecture doc calls "the trust-critical metric" — the
 * share of an employee's AI turns that were grounded in verified knowledge.
 * A declining rate is what should prompt a human to look at that employee's
 * knowledge base or script, before customers notice the AI improvising.
 */
export function calculateGroundingRates(
  turnsByEmployee: Map<string, TurnRecord[]>,
): GroundingRateResult[] {
  const results: GroundingRateResult[] = [];

  for (const [employeeId, turns] of turnsByEmployee) {
    const aiTurns = turns.filter((t) => t.role === 'ai' && t.wasGrounded !== null);
    if (aiTurns.length === 0) continue;

    const grounded = aiTurns.filter((t) => t.wasGrounded === true).length;

    results.push({
      employeeId,
      totalTurns: aiTurns.length,
      groundedTurns: grounded,
      rate: grounded / aiTurns.length,
    });
  }

  return results.sort((a, b) => a.rate - b.rate); // worst first — what needs attention
}

// ---------------------------------------------------------------------------
// Lost-reason analysis
// ---------------------------------------------------------------------------

export interface LostReasonSummary {
  reason: string;
  count: number;
  share: number;
}

export function analyzeLostReasons(lostDeals: { lostReason: string | null }[]): LostReasonSummary[] {
  const withReason = lostDeals.filter((d) => d.lostReason?.trim());
  if (withReason.length === 0) return [];

  const counts = new Map<string, number>();
  for (const deal of withReason) {
    const reason = deal.lostReason!.trim();
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, count, share: count / withReason.length }))
    .sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------------------
// A/B test significance
// ---------------------------------------------------------------------------

export interface AbTestResult {
  variantAConversions: number;
  variantATotal: number;
  variantBConversions: number;
  variantBTotal: number;
}

export interface AbTestVerdict {
  winner: 'a' | 'b' | 'inconclusive';
  variantARate: number;
  variantBRate: number;
  /** True once both variants have enough samples to draw any conclusion at all. */
  hasSufficientSample: boolean;
}

/**
 * Decides a winner between two prompt variants.
 *
 * Deliberately simple two-proportion comparison with a minimum sample floor,
 * not a full statistical significance test (chi-square, etc.) — Phase 0
 * flagged that pilot tenants will not have volume for a rigorous test, and a
 * simple rate comparison that is honest about needing more data ("inconclusive")
 * is more useful than a sophisticated test that always returns "not significant"
 * because the sample is too small regardless of method.
 */
export function evaluateAbTest(result: AbTestResult, minSamplePerVariant = 30): AbTestVerdict {
  const hasSufficientSample =
    result.variantATotal >= minSamplePerVariant && result.variantBTotal >= minSamplePerVariant;

  const variantARate = result.variantATotal > 0 ? result.variantAConversions / result.variantATotal : 0;
  const variantBRate = result.variantBTotal > 0 ? result.variantBConversions / result.variantBTotal : 0;

  if (!hasSufficientSample) {
    return { winner: 'inconclusive', variantARate, variantBRate, hasSufficientSample };
  }

  // A meaningful gap, not just any gap — under a small sample even a real
  // process can show a few points of difference by chance.
  const MEANINGFUL_GAP = 0.05;
  const gap = Math.abs(variantARate - variantBRate);

  if (gap < MEANINGFUL_GAP) {
    return { winner: 'inconclusive', variantARate, variantBRate, hasSufficientSample };
  }

  return {
    winner: variantARate > variantBRate ? 'a' : 'b',
    variantARate,
    variantBRate,
    hasSufficientSample,
  };
}
