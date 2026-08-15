/**
 * A/B test variant assignment.
 *
 * Pure decision function — same "state in, decision out" shape as the
 * outbound compliance guard and usage-cap evaluation. Deciding which variant
 * a new conversation gets is deterministic given the two running counts, not
 * a coin flip per call, so a bursty dispatch (many conversations created in
 * the same tick) still converges on an even split rather than drifting from
 * one lucky/unlucky streak of randomness.
 */

export interface AbAssignmentCounts {
  variantACount: number;
  variantBCount: number;
}

export type AbVariant = 'a' | 'b';

/**
 * Assigns whichever variant currently has fewer conversations — a running
 * tally, not a random draw, so a test converges on a 50/50 split by
 * construction rather than by law-of-large-numbers luck. Ties go to variant
 * A (arbitrary but deterministic, so the same counts always produce the same
 * assignment, which matters for testability).
 */
export function assignAbVariant(counts: AbAssignmentCounts): AbVariant {
  return counts.variantACount <= counts.variantBCount ? 'a' : 'b';
}
