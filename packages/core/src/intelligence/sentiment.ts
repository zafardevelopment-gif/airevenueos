/**
 * Sentiment classification (brief §7.9).
 *
 * Rule-based for the same reasons as intent scoring: no added latency on the
 * voice path, and a classification a support agent can verify by eye rather
 * than trusting a black box. Order of checks matters — anger and confusion are
 * checked before the milder categories so a message that is both frustrated
 * and mentions a positive word ("this is annoying but okay") is not misread as
 * simply "happy".
 */

export type SentimentLabel =
  | 'interested' | 'neutral' | 'happy' | 'confused' | 'angry' | 'busy' | 'excited';

interface SentimentRule {
  label: SentimentLabel;
  pattern: RegExp;
}

const RULES: SentimentRule[] = [
  {
    label: 'angry',
    pattern: /\b(ridiculous|unacceptable|angry|furious|scam|fraud|waste of (my )?time|stop calling|harass)\b/i,
  },
  {
    label: 'confused',
    pattern: /\b(confus(ed|ing)|don't understand|what do you mean|i'm lost|unclear|not sure what)\b/i,
  },
  {
    label: 'busy',
    pattern: /\b(busy|can'?t talk (now|right now)|call (me )?(back|later)|in a meeting|driving)\b/i,
  },
  {
    label: 'excited',
    pattern: /\b(amazing|awesome|love (it|this)|can'?t wait|exactly what (i|we) need|perfect)\b/i,
  },
  {
    label: 'happy',
    pattern: /\b(great|good|thanks|thank you|nice|sounds good|helpful)\b/i,
  },
  {
    label: 'interested',
    pattern: /\b(tell me more|how does|what about|interested|curious|would like to know)\b/i,
  },
];

/**
 * Classifies the dominant sentiment of a single message.
 *
 * Returns `neutral` rather than a best guess when nothing matches — a false
 * "happy" or "angry" reading would make the AI adapt its tone in the wrong
 * direction, which is worse than not adapting at all.
 */
export function classifySentiment(message: string): SentimentLabel {
  for (const rule of RULES) {
    if (rule.pattern.test(message)) return rule.label;
  }
  return 'neutral';
}

/**
 * Tone guidance for the system prompt, keyed by detected sentiment.
 *
 * The AI should adapt pacing and tone (brief §7.9) — this is where "detected
 * angry" becomes an actual instruction rather than a label nobody acts on.
 */
export const SENTIMENT_GUIDANCE: Record<SentimentLabel, string> = {
  angry:
    'The customer sounds frustrated. Slow down, acknowledge the frustration directly, and do not try to sell anything until it is addressed. Consider offering to connect them with a person.',
  confused:
    'The customer seems unsure what you mean. Simplify your language, avoid jargon, and check understanding before moving on.',
  busy:
    'The customer is short on time. Be brief and offer to continue at a better time rather than pressing on.',
  excited:
    'The customer is enthusiastic. Match the energy, but stay accurate — do not overpromise just because they are engaged.',
  happy:
    'The conversation is going well. Continue naturally.',
  interested:
    'The customer wants to know more. Give a clear, specific answer rather than a generic pitch.',
  neutral: '',
};
