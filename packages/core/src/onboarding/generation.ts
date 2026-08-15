import { z } from 'zod';
import type { Result } from '../shared/result';
import { ok, err, appError } from '../shared/result';

/**
 * Onboarding asset generation.
 *
 * The brief's central promise is that a customer never writes a prompt. This
 * module turns what they told us during onboarding — plus whatever we crawled
 * or they uploaded — into FAQs, a sales script, objection handling, and
 * message templates.
 *
 * Everything produced here is a DRAFT. The customer reviews and edits before
 * activation, and nothing generated reaches a real person until they approve
 * it. That is both the brief's requirement and simple prudence: an AI-written
 * refund policy that nobody read is a liability with the company's name on it.
 *
 * The LLM is injected as an interface so this module stays vendor-free and
 * unit-testable.
 */

export interface GenerationInput {
  companyName: string;
  industry: string;
  businessType?: string;
  languages: string[];
  country: string;
  currency: string;
  /** Extracted knowledge base text — the grounding for everything generated. */
  knowledgeExcerpt: string;
  products: {
    name: string;
    description?: string;
    pricing?: string;
  }[];
  /**
   * An admin-curated starting point for this industry (`prompt_templates`,
   * migration 0018), if one exists. Passed as style/structure inspiration
   * only — generation still writes fresh content grounded in this tenant's
   * own knowledge base, never copies the template verbatim, since a
   * template that doesn't mention this tenant's actual products would
   * otherwise leak through as ungrounded claims.
   */
  templateHint?: string;
}

// ---------------------------------------------------------------------------
// Output schemas
// ---------------------------------------------------------------------------

/**
 * Schemas are the contract with the model.
 *
 * Every generation is validated against these before it is stored. Models
 * drift, ignore instructions, and occasionally return prose where an array was
 * asked for — writing that into the database unvalidated means a UI crash days
 * later with no obvious cause.
 */

export const faqSchema = z.object({
  question: z.string().min(5).max(300),
  answer: z.string().min(10).max(2000),
});

export const objectionSchema = z.object({
  objection: z.string().min(3).max(200),
  response: z.string().min(10).max(1500),
});

export const generatedAssetsSchema = z.object({
  faqs: z.array(faqSchema).min(1).max(30),
  objections: z.array(objectionSchema).min(1).max(20),
  greeting: z.string().min(10).max(500),
  systemPrompt: z.string().min(100).max(8000),
});

export type GeneratedAssets = z.infer<typeof generatedAssetsSchema>;

export const messageTemplateSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z0-9_]{1,60}$/, 'Meta requires lowercase letters, numbers and underscores.'),
  category: z.enum(['utility', 'marketing']),
  body: z.string().min(10).max(1024),
  variables: z.array(z.string()),
});

export type GeneratedTemplate = z.infer<typeof messageTemplateSchema>;

// ---------------------------------------------------------------------------
// LLM port
// ---------------------------------------------------------------------------

/** Narrow port so `core` never sees a provider SDK type. */
export interface GenerationLlm {
  complete(request: {
    messages: { role: 'system' | 'user'; content: string }[];
    jsonMode?: boolean;
    maxTokens?: number;
    temperature?: number;
  }): Promise<{ content: string }>;
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

/**
 * Instruction shared by every generation call.
 *
 * The grounding rule is repeated here and in the runtime prompt because a
 * hallucinated fact baked into a *generated FAQ* is worse than one improvised
 * in conversation — it gets reviewed once, approved, and then repeated
 * verbatim to every customer thereafter.
 */
const GROUNDING_RULE = [
  'Use only the information provided. Do not invent prices, discounts, timelines,',
  'guarantees, certifications, or client names. If the material does not cover',
  'something, leave it out rather than filling the gap with a plausible guess.',
].join(' ');

function assetsPrompt(input: GenerationInput): string {
  const productList = input.products.length
    ? input.products
        .map((p) =>
          [`- ${p.name}`, p.description, p.pricing ? `Pricing: ${p.pricing}` : null]
            .filter(Boolean)
            .join(' — '),
        )
        .join('\n')
    : 'No products listed yet.';

  return [
    `You are setting up an AI sales employee for ${input.companyName},`,
    `a ${input.businessType ?? 'business'} in the ${input.industry} industry,`,
    `operating in ${input.country} and selling in ${input.currency}.`,
    '',
    'Products and services:',
    productList,
    '',
    'Reference material from their website and documents:',
    '"""',
    // Trimmed to keep the request inside the context window with headroom for
    // the response. The excerpt is chosen upstream to be the most relevant part.
    input.knowledgeExcerpt.slice(0, 12_000),
    '"""',
    '',
    ...(input.templateHint
      ? [
          `A starting-point style guide for this industry (tone and structure only —`,
          `never copy facts from it; every claim must still come from the reference`,
          `material above, not this guide):`,
          '"""',
          input.templateHint.slice(0, 2_000),
          '"""',
          '',
        ]
      : []),
    GROUNDING_RULE,
    '',
    'Produce JSON with exactly these keys:',
    '',
    '- "faqs": 8–15 questions a real prospect would ask, with answers drawn from',
    '  the material. Favour the awkward questions — price, contract length,',
    '  refunds, what happens if it does not work — over easy marketing ones.',
    '',
    '- "objections": 5–8 realistic objections with responses. Acknowledge the',
    '  concern before answering it. Never pressure, never invent a discount.',
    '',
    '- "greeting": one or two sentences to open a conversation. State who is',
    '  calling and why, and ask if now is a good time. No hard pitch.',
    '',
    '- "systemPrompt": instructions for the AI employee covering how it should',
    '  speak, what it sells, when to escalate to a human, and what it must never',
    '  claim. Write it addressed to the AI. Include an explicit instruction to',
    '  answer only from verified knowledge and to offer to check rather than',
    '  guess.',
    '',
    input.languages.length > 1
      ? `The employee speaks ${input.languages.join(', ')}. Write in ${input.languages[0]}, and note in the system prompt that it should mirror whichever language the customer uses.`
      : `Write in ${input.languages[0] ?? 'English'}.`,
    '',
    'Sound like a competent human colleague, not a brochure. Short sentences.',
    'No exclamation marks, no "unlock", "revolutionary", or "game-changing".',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

export async function generateOnboardingAssets(
  input: GenerationInput,
  llm: GenerationLlm,
): Promise<Result<GeneratedAssets>> {
  if (input.knowledgeExcerpt.trim().length < 100) {
    // Generating from nothing produces confident, generic, wrong content — the
    // worst possible output because it looks finished.
    return err(
      appError(
        'VALIDATION',
        'We need more about your business first. Add your website or upload a document, then generate.',
      ),
    );
  }

  let raw: string;
  try {
    const response = await llm.complete({
      messages: [
        {
          role: 'system',
          content:
            'You write sales enablement material. You return valid JSON and nothing else. ' +
            'You never invent facts that are not in the material you are given.',
        },
        { role: 'user', content: assetsPrompt(input) },
      ],
      jsonMode: true,
      maxTokens: 4000,
      // Low but not zero: the content should read naturally, not identically
      // for every tenant in the same industry.
      temperature: 0.4,
    });
    raw = response.content;
  } catch (cause) {
    console.error('[onboarding] generation failed', cause);
    return err(
      appError('PROVIDER_ERROR', 'We could not generate your content just now. Try again.'),
    );
  }

  return parseAssets(raw);
}

/**
 * Parses and validates a model response.
 *
 * Exported for testing: the failure modes here — fenced JSON, truncation,
 * missing keys — are exactly what needs coverage, and they are tedious to
 * reproduce through a live model.
 */
export function parseAssets(raw: string): Result<GeneratedAssets> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripCodeFence(raw));
  } catch {
    return err(
      appError('PROVIDER_ERROR', 'We got an unreadable response. Try generating again.'),
    );
  }

  const validated = generatedAssetsSchema.safeParse(parsed);
  if (!validated.success) {
    console.error('[onboarding] schema mismatch', validated.error.issues.slice(0, 3));
    return err(
      appError(
        'PROVIDER_ERROR',
        'The generated content was incomplete. Try again, or add more detail about your business.',
      ),
    );
  }

  return ok(validated.data);
}

/**
 * Models wrap JSON in ```json fences despite being told not to, and truncated
 * responses leave an unterminated fence.
 */
function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)(?:\n```)?$/.exec(trimmed);
  return fenced?.[1] ?? trimmed;
}

// ---------------------------------------------------------------------------
// WhatsApp templates
// ---------------------------------------------------------------------------

/**
 * Reasons Meta rejects templates, from the setup guide.
 *
 * Checked before submission rather than after: a rejection costs the customer
 * a day of waiting, and the fixes are mechanical.
 */
export interface TemplateLintIssue {
  severity: 'error' | 'warning';
  message: string;
}

export function lintTemplate(template: {
  name: string;
  body: string;
  category: string;
}): TemplateLintIssue[] {
  const issues: TemplateLintIssue[] = [];

  if (!/^[a-z0-9_]{1,60}$/.test(template.name)) {
    issues.push({
      severity: 'error',
      message: 'The name must use only lowercase letters, numbers and underscores.',
    });
  }

  const withoutVariables = template.body.replace(/\{\{\s*\d+\s*\}\}/g, '').trim();

  // Meta's most common rejection: a template that is just a link.
  const bareLink = /^https?:\/\/\S+$/.test(withoutVariables);
  const bareNumber = /^\+?[\d\s-]{7,}$/.test(withoutVariables);

  if (bareLink || bareNumber) {
    issues.push({
      severity: 'error',
      message:
        'A template cannot be only a link or phone number. Add a sentence explaining what it is.',
    });
  }

  if (withoutVariables.length < 10) {
    issues.push({
      severity: 'error',
      message: 'This is too short. Meta rejects templates without meaningful content.',
    });
  }

  if (template.body.length > 1024) {
    issues.push({
      severity: 'error',
      message: 'Templates are limited to 1024 characters.',
    });
  }

  // Variables must be sequential from 1 — Meta rejects gaps.
  const variables = [...template.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)]
    .map((m) => Number(m[1]))
    .sort((a, b) => a - b);

  if (variables.length > 0) {
    const expected = Array.from({ length: variables.length }, (_, i) => i + 1);
    if (JSON.stringify([...new Set(variables)]) !== JSON.stringify(expected)) {
      issues.push({
        severity: 'error',
        message: 'Variables must be numbered {{1}}, {{2}}, {{3}} with no gaps.',
      });
    }
  }

  if (/^\{\{\s*\d+\s*\}\}/.test(template.body.trim())) {
    issues.push({
      severity: 'warning',
      message: 'Starting with a variable is often rejected. Begin with real words.',
    });
  }

  if (template.category === 'marketing') {
    issues.push({
      severity: 'warning',
      message:
        'Marketing templates take longer to approve and need an opt-in. Use "utility" if this follows up on something the customer started.',
    });
  }

  return issues;
}
