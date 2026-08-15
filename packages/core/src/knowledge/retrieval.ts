import { GROUNDING_CONFIDENCE_THRESHOLD } from '@arvo/config';

/**
 * Retrieval and grounding.
 *
 * This module decides whether the AI is allowed to assert something. It is the
 * difference between a sales agent that is useful and one that invents a
 * discount the business never offered — which is a legal problem, not a
 * quality problem.
 *
 * Two mechanisms:
 *
 *  1. A confidence threshold on retrieval. Below it, the AI is instructed to
 *     say it will check and follow up rather than guess.
 *  2. Post-generation claim checking. Specific figures — prices, percentages,
 *     durations — must appear in the retrieved context. A model that has been
 *     told "answer only from context" will still occasionally produce a
 *     plausible number, and a plausible wrong price is worse than no answer.
 */

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  title: string;
  content: string;
  metadata: { page?: number; heading?: string; url?: string; section?: string };
  /** Fused RRF rank score — good for ordering, not calibrated for thresholds. */
  score: number;
  /** Raw cosine similarity, 0–1. This is what the threshold applies to. */
  similarity: number;
}

export interface GroundingAssessment {
  /** Whether the AI may assert an answer from this context. */
  grounded: boolean;
  /** Highest similarity among retrieved chunks. */
  confidence: number;
  chunks: RetrievedChunk[];
  reason: 'sufficient' | 'no_results' | 'below_threshold';
}

/**
 * Decides whether retrieved context supports an answer.
 *
 * Applied to raw cosine `similarity`, never the fused `score`. RRF scores are
 * rank-based and their absolute magnitude depends on how many rankers matched,
 * so a threshold on them would drift with corpus size — it would tighten as a
 * knowledge base grew, which is exactly backwards.
 */
export function assessGrounding(
  chunks: RetrievedChunk[],
  threshold: number = GROUNDING_CONFIDENCE_THRESHOLD,
): GroundingAssessment {
  if (chunks.length === 0) {
    return { grounded: false, confidence: 0, chunks: [], reason: 'no_results' };
  }

  const confidence = Math.max(...chunks.map((c) => c.similarity));

  if (confidence < threshold) {
    // Chunks are still returned: the AI can use them to ask a better
    // clarifying question even when it may not assert an answer.
    return { grounded: false, confidence, chunks, reason: 'below_threshold' };
  }

  return { grounded: true, confidence, chunks, reason: 'sufficient' };
}

/**
 * Renders retrieved chunks for the model.
 *
 * Sources are numbered so the model can cite them and the UI can link back to
 * the document. Without citations a customer cannot check a claim, and support
 * cannot diagnose a wrong answer.
 */
export function formatContext(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) return '';

  return chunks
    .map((chunk, i) => {
      const location = [
        chunk.metadata.heading,
        chunk.metadata.page ? `page ${chunk.metadata.page}` : null,
        chunk.metadata.section,
      ]
        .filter(Boolean)
        .join(', ');

      const header = location
        ? `[${i + 1}] ${chunk.title} — ${location}`
        : `[${i + 1}] ${chunk.title}`;

      return `${header}\n${chunk.content}`;
    })
    .join('\n\n---\n\n');
}

// ---------------------------------------------------------------------------
// Claim verification
// ---------------------------------------------------------------------------

export interface ClaimCheck {
  passed: boolean;
  unsupported: string[];
}

/**
 * Numeric claims that must be traceable to the context.
 *
 * Currency amounts (₹5,000 / Rs. 4999 / $99), percentages, and durations. These
 * are the claims that cause commercial disputes; prose is left alone because
 * paraphrasing is legitimate and flagging it would make the check useless
 * through false positives.
 */
const CLAIM_PATTERNS = [
  /(?:₹|Rs\.?\s?|INR\s?|\$|USD\s?)\s?[\d,]+(?:\.\d{1,2})?/gi,
  /\b\d+(?:\.\d+)?\s?%/g,
  /\b\d+\s?(?:day|days|week|weeks|month|months|year|years)\b/gi,
];

/**
 * Checks that every specific figure in a response appears in the context.
 *
 * Digits are compared after stripping separators and currency symbols, so
 * "₹5,000" in the answer matches "Rs. 5000" in the source. A model that
 * reformats a number is fine; one that invents a number is not.
 */
export function verifyClaims(response: string, chunks: RetrievedChunk[]): ClaimCheck {
  const context = chunks.map((c) => c.content).join(' ');
  const contextDigits = normalizeNumbers(context);

  const unsupported: string[] = [];

  for (const pattern of CLAIM_PATTERNS) {
    // Patterns are module-level with /g, so lastIndex must be reset or
    // successive calls silently skip matches.
    pattern.lastIndex = 0;

    for (const match of response.matchAll(pattern)) {
      const claim = match[0];
      const digits = normalizeNumbers(claim);
      if (!digits) continue;

      if (!contextDigits.includes(digits)) {
        unsupported.push(claim.trim());
      }
    }
  }

  return {
    passed: unsupported.length === 0,
    unsupported: [...new Set(unsupported)],
  };
}

/** Reduces text to its digit sequences so formatting differences don't matter. */
function normalizeNumbers(text: string): string {
  return text
    .replace(/[,\s]/g, '')
    .replace(/[₹$]|Rs\.?|INR|USD/gi, '')
    .toLowerCase();
}

// ---------------------------------------------------------------------------
// Prompt assembly
// ---------------------------------------------------------------------------

export interface GroundedPromptOptions {
  basePrompt: string;
  assessment: GroundingAssessment;
  /** Language for the fallback wording, e.g. 'en' or 'hi'. */
  language?: string;
}

/**
 * Composes the system prompt for a turn.
 *
 * When grounding fails the prompt is *replaced*, not merely appended to. An
 * instruction like "don't make things up" bolted onto the end of a persuasive
 * sales persona loses to the persona — the model has been told at length to be
 * convincing and helpful. Constraining the whole instruction is what actually
 * changes the behaviour.
 */
export function buildGroundedPrompt(options: GroundedPromptOptions): string {
  const { basePrompt, assessment } = options;

  if (!assessment.grounded) {
    return [
      basePrompt,
      '',
      '## Important: you do not have a confident answer',
      '',
      'Your knowledge base does not contain a clear answer to what was just asked.',
      '',
      'You must:',
      '- Say plainly that you want to confirm this before answering.',
      '- Offer to check and follow up, or to connect them with a colleague.',
      '- Ask a clarifying question if that would help.',
      '',
      'You must not:',
      '- Guess at prices, features, dates, or policies.',
      '- Infer an answer from general knowledge about this industry.',
      '- State anything as fact that is not in the context below.',
      '',
      assessment.chunks.length > 0
        ? `Loosely related material, for context only — do not quote figures from it:\n\n${formatContext(assessment.chunks)}`
        : 'No relevant material was found.',
    ].join('\n');
  }

  return [
    basePrompt,
    '',
    '## Verified information',
    '',
    'Answer using only the sources below. Cite them as [1], [2] when you state a',
    'specific fact. If the answer is not here, say you will check rather than',
    'guessing.',
    '',
    formatContext(assessment.chunks),
  ].join('\n');
}

/**
 * Wording used when the AI must decline to answer.
 *
 * Hindi included because the pilot industries are India-first and code-switching
 * mid-conversation is normal there; falling back to English at exactly the
 * moment the AI is admitting uncertainty reads badly.
 */
export function fallbackResponse(language = 'en'): string {
  const responses: Record<string, string> = {
    en: "That's a good question — let me confirm the exact details and come back to you shortly.",
    hi: 'अच्छा सवाल है — मैं सही जानकारी confirm करके आपको बताता हूँ।',
  };
  return responses[language] ?? responses.en!;
}
