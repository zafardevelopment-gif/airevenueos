import { z } from 'zod';
import type { LeadMemorySnapshot } from './engine';

/**
 * Lead memory extraction and merge.
 *
 * `engine.ts` reads memory into every prompt; this module is how memory gets
 * written. The two are deliberately separate: reading happens on the hot path
 * of every turn, writing happens once per conversation (or on a trigger),
 * so a bug in extraction cannot introduce per-turn latency into the part of
 * the system with a 1200ms voice budget.
 */

export interface ExtractedFact {
  key: string;
  value: string;
  confidence: number;
  sourceTurnSeq: number;
}

const extractionResultSchema = z.object({
  budget: z.string().max(200).nullable(),
  decisionMaker: z.string().max(200).nullable(),
  timeline: z.string().max(200).nullable(),
  painPoints: z.array(z.string().max(200)).max(10),
  competitors: z.array(z.string().max(100)).max(10),
  facts: z
    .array(
      z.object({
        key: z.string().max(80),
        value: z.string().max(300),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(20),
});

export type MemoryExtractionResult = z.infer<typeof extractionResultSchema>;

/** Narrow LLM port, matching the one in onboarding/generation.ts. */
export interface MemoryLlm {
  complete(request: {
    messages: { role: 'system' | 'user'; content: string }[];
    jsonMode?: boolean;
    maxTokens?: number;
  }): Promise<{ content: string }>;
}

const EXTRACTION_PROMPT = [
  'Read this sales conversation and extract only what was explicitly stated —',
  'never infer or guess. If something was not mentioned, leave it null or empty.',
  '',
  'Return JSON with: budget, decisionMaker, timeline (all string or null),',
  'painPoints (string array), competitors (string array), and facts',
  '(array of {key, value, confidence 0-1} for anything else worth remembering —',
  'preferred language, company size, previous vendor, urgency, etc).',
  '',
  'Confidence should reflect how directly it was stated: 1.0 for an explicit',
  'statement ("my budget is 50 lakhs"), lower for something implied.',
].join('\n');

/**
 * Extracts structured facts from a completed conversation.
 *
 * Runs after a conversation ends, not per-turn — extraction quality benefits
 * from seeing the whole exchange (a budget mentioned early and refined later
 * should merge to the refined figure), and running it once keeps LLM spend
 * proportional to conversations rather than turns.
 */
export async function extractMemory(
  transcript: { role: string; content: string; seq: number }[],
  llm: MemoryLlm,
): Promise<MemoryExtractionResult | null> {
  const conversationText = transcript
    .map((t) => `[${t.seq}] ${t.role}: ${t.content}`)
    .join('\n');

  if (conversationText.trim().length < 20) return null;

  let raw: string;
  try {
    const response = await llm.complete({
      messages: [
        { role: 'system', content: EXTRACTION_PROMPT },
        { role: 'user', content: conversationText.slice(0, 16_000) },
      ],
      jsonMode: true,
      maxTokens: 1000,
    });
    raw = response.content;
  } catch (cause) {
    console.error('[memory] extraction request failed', cause);
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(stripFence(raw));
    const validated = extractionResultSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

/**
 * Merges freshly extracted facts into existing memory.
 *
 * New information wins over old for scalar fields (budget, timeline) — a
 * customer's stated budget in the most recent call supersedes an earlier one.
 * Lists (pain points, competitors) are unioned rather than replaced, because a
 * competitor mentioned in call 1 is still relevant in call 3 even if it is not
 * repeated. Facts merge by key, keeping whichever has higher confidence.
 */
export function mergeMemory(
  existing: LeadMemorySnapshot,
  extracted: MemoryExtractionResult,
): LeadMemorySnapshot {
  const factsByKey = new Map(existing.facts.map((f) => [f.key, f]));

  for (const fact of extracted.facts) {
    const current = factsByKey.get(fact.key);
    if (!current || fact.confidence >= current.confidence) {
      factsByKey.set(fact.key, fact);
    }
  }

  return {
    ...(extracted.budget ? { budget: extracted.budget } : existing.budget ? { budget: existing.budget } : {}),
    ...(extracted.decisionMaker
      ? { decisionMaker: extracted.decisionMaker }
      : existing.decisionMaker
        ? { decisionMaker: existing.decisionMaker }
        : {}),
    ...(extracted.timeline
      ? { timeline: extracted.timeline }
      : existing.timeline
        ? { timeline: existing.timeline }
        : {}),
    painPoints: dedupe([...existing.painPoints, ...extracted.painPoints]),
    competitors: dedupe([...existing.competitors, ...extracted.competitors]),
    ...(existing.summary ? { summary: existing.summary } : {}),
    facts: [...factsByKey.values()],
  };
}

function dedupe(items: string[]): string[] {
  const seen = new Map<string, string>();
  for (const item of items) {
    const key = item.trim().toLowerCase();
    if (key && !seen.has(key)) seen.set(key, item.trim());
  }
  return [...seen.values()];
}

function stripFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)(?:\n```)?$/.exec(trimmed);
  return fenced?.[1] ?? trimmed;
}
