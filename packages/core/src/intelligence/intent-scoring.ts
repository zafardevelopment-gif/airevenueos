/**
 * Buying intent scoring (brief §7.8).
 *
 * Deliberately rule-based rather than a second LLM call per turn. Two reasons:
 *
 *  1. Latency — voice has a 1200ms budget for the whole turn; a scoring call
 *     is spend and time the budget cannot afford on every single utterance.
 *
 *  2. Auditability — a customer or support agent asking "why is this lead
 *     rated 82?" deserves an answer that traces to specific signals, not "the
 *     model said so". A rule-based score can show its work.
 *
 * The score is a signal for triage, not a verdict — it feeds the human
 * takeover threshold and the CRM sort order, and both tolerate the reduced
 * precision this trades for speed and explainability.
 */

export interface IntentSignal {
  label: string;
  weight: number;
}

export interface IntentAssessment {
  score: number;
  temperature: 'cold' | 'warm' | 'hot';
  signals: IntentSignal[];
}

const POSITIVE_PATTERNS: { label: string; weight: number; pattern: RegExp }[] = [
  { label: 'asked about pricing', weight: 15, pattern: /\b(price|pricing|cost|how much|charges?)\b/i },
  { label: 'asked how to buy', weight: 20, pattern: /\b(sign up|buy|purchase|subscribe|get started|proceed)\b/i },
  { label: 'asked about a demo', weight: 15, pattern: /\b(demo|walkthrough|show me|see it)\b/i },
  { label: 'gave a timeline', weight: 15, pattern: /\b(this week|this month|urgently|asap|deadline|by (next week|next month|the end of|tomorrow|monday|friday)|need (it|this) (by|before))\b/i },
  { label: 'stated budget', weight: 15, pattern: /\b(budget is|can spend|willing to pay|₹|rs\.?\s?\d|inr)\b/i },
  { label: 'confirmed decision authority', weight: 15, pattern: /\b(i (decide|approve)|i'm the (owner|founder|decision maker))\b/i },
  { label: 'asked for a contract or agreement', weight: 20, pattern: /\b(contract|agreement|invoice|quotation)\b/i },
  { label: 'positive affirmation', weight: 5, pattern: /\b(sounds good|perfect|great|yes please|let's do it)\b/i },
];

const NEGATIVE_PATTERNS: { label: string; weight: number; pattern: RegExp }[] = [
  { label: 'asked to stop contact', weight: -40, pattern: /\b(stop (calling|texting|contacting)|remove me|unsubscribe|not interested)\b/i },
  { label: 'deferred indefinitely', weight: -15, pattern: /\b(maybe (later|someday)|not (right )?now|call (me )?(next|later) (month|year))\b/i },
  { label: 'expressed price objection without follow-up', weight: -5, pattern: /\b(too expensive|can't afford|out of (my )?budget)\b/i },
  { label: 'said they are just browsing', weight: -10, pattern: /\b(just (looking|browsing|researching)|no rush)\b/i },
];

/**
 * Scores one customer turn's contribution to intent.
 *
 * Called per turn and accumulated by the caller (which holds the running
 * total per lead) — this function is stateless so it is trivially testable
 * and safe to call from either the voice or messaging path identically.
 */
export function scoreTurn(customerMessage: string): IntentSignal[] {
  const signals: IntentSignal[] = [];

  for (const { label, weight, pattern } of POSITIVE_PATTERNS) {
    if (pattern.test(customerMessage)) signals.push({ label, weight });
  }
  for (const { label, weight, pattern } of NEGATIVE_PATTERNS) {
    if (pattern.test(customerMessage)) signals.push({ label, weight });
  }

  return signals;
}

/**
 * Combines a running score with this turn's signals.
 *
 * Decays toward neutral slightly on every turn before applying new signals —
 * without decay, a lead who showed strong interest three weeks ago and has
 * gone quiet since would stay permanently "hot", which defeats the purpose of
 * a temperature that is supposed to reflect current engagement.
 */
export function updateIntentScore(
  currentScore: number,
  newSignals: IntentSignal[],
  options: { decayFactor?: number } = {},
): IntentAssessment {
  const decayFactor = options.decayFactor ?? 0.97;
  const decayed = currentScore * decayFactor;

  const delta = newSignals.reduce((sum, s) => sum + s.weight, 0);
  const score = clamp(Math.round(decayed + delta), 0, 100);

  return { score, temperature: temperatureFor(score), signals: newSignals };
}

function temperatureFor(score: number): IntentAssessment['temperature'] {
  if (score >= 70) return 'hot';
  if (score >= 35) return 'warm';
  return 'cold';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Rough conversion probability from a score, for display only.
 *
 * Explicitly not a calibrated model — a real probability would need
 * historical outcome data this MVP does not yet have. Presented as "roughly"
 * in the UI so it is not mistaken for one.
 */
export function estimateConversionProbability(score: number): number {
  return Math.round((score / 100) ** 1.5 * 100) / 100;
}
