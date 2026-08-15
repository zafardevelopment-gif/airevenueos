/**
 * Objection detection (brief §7.10).
 *
 * Detection is rule-based and returns a category; the RESPONSE comes from the
 * tenant's own `products.objections` field, never from this module. Two
 * reasons that separation matters: the objection playbook must be the
 * business's own words (a generic "I understand your concern about price..."
 * script is exactly what makes AI sales conversations feel hollow), and it
 * must be reviewable/editable by the tenant per the brief's requirement that
 * generated assets are approved by a human before use.
 */

export type ObjectionCategory =
  | 'price'
  | 'needs_approval'
  | 'using_competitor'
  | 'call_later'
  | 'needs_demo'
  | 'needs_documentation'
  | 'needs_comparison'
  | 'trust_concern';

interface ObjectionRule {
  category: ObjectionCategory;
  pattern: RegExp;
}

const RULES: ObjectionRule[] = [
  {
    category: 'price',
    pattern: /\b(too expensive|can'?t afford|out of (my |our )?budget|too much money|cheaper (option|alternative))\b/i,
  },
  {
    category: 'needs_approval',
    pattern: /\b(need to (check with|ask|discuss with)|my (boss|manager|partner|spouse|team) (needs to|has to)|need approval|not my decision)\b/i,
  },
  {
    category: 'using_competitor',
    pattern: /\b(already (use|using|have)|current(ly)? (use|using)|we use \w+ (already|currently)|happy with (our|my) current)\b/i,
  },
  {
    category: 'call_later',
    pattern: /\b(call (me )?(back )?(later|next week|next month)|not (a )?(good|the right) time|busy right now)\b/i,
  },
  {
    category: 'needs_demo',
    pattern: /\b(need to see it|can i (see|try)|show me (how|first)|demo before)\b/i,
  },
  {
    category: 'needs_documentation',
    pattern: /\b(send me (something|details|info)|in writing|need (it )?on paper|documentation|brochure)\b/i,
  },
  {
    category: 'needs_comparison',
    pattern: /\b(how (does this|is this) (different|better)|compared to|vs\.?\s|versus|what makes you different)\b/i,
  },
  {
    category: 'trust_concern',
    pattern: /\b(is this (legit|real|a scam)|how do i know|never heard of (you|this company)|reviews?|references)\b/i,
  },
];

export function detectObjection(message: string): ObjectionCategory | undefined {
  for (const rule of RULES) {
    if (rule.pattern.test(message)) return rule.category;
  }
  return undefined;
}

/**
 * Looks up the tenant's own response for a detected objection category.
 *
 * `objections` is the tenant's `products.objections` field: an array of
 * `{objection, response}` pairs written in their own words (or generated then
 * approved — see onboarding/generation.ts). Matching is fuzzy on the stored
 * objection text since a tenant might phrase "too expensive" as a full
 * sentence.
 */
export function findObjectionResponse(
  category: ObjectionCategory,
  objections: { objection: string; response: string }[],
): string | undefined {
  const keywords = CATEGORY_KEYWORDS[category];

  const match = objections.find((entry) =>
    keywords.some((keyword) => entry.objection.toLowerCase().includes(keyword)),
  );

  return match?.response;
}

const CATEGORY_KEYWORDS: Record<ObjectionCategory, string[]> = {
  price: ['expensive', 'price', 'cost', 'afford', 'budget'],
  needs_approval: ['approval', 'boss', 'manager', 'decision', 'team'],
  using_competitor: ['competitor', 'already using', 'current', 'switch'],
  call_later: ['later', 'busy', 'time', 'not now'],
  needs_demo: ['demo', 'trial', 'try', 'see it'],
  needs_documentation: ['brochure', 'writing', 'documentation', 'details'],
  needs_comparison: ['compare', 'versus', 'different', 'competitor'],
  trust_concern: ['scam', 'legit', 'trust', 'review'],
};
