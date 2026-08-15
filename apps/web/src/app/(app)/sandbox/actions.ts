'use server';

import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import {
  assessGrounding,
  buildGroundedPrompt,
  verifyClaims,
  fallbackResponse,
  type RetrievedChunk,
} from '@arvo/core';
import { GROUNDING_CONFIDENCE_THRESHOLD } from '@arvo/config';
import { providers } from '@arvo/providers';
import { serverEnv } from '@arvo/config';
import { requireSession, supabaseServer } from '@/lib/auth';

/**
 * Sandbox conversation turn.
 *
 * A real conversation against the tenant's real knowledge base that contacts
 * nobody and costs no telephony or messaging spend. This is what makes the
 * "test before you go live" promise real rather than a demo video.
 *
 * The full grounding path runs here — retrieval, threshold, claim
 * verification. Sandbox exists so a customer can see when their AI *doesn't*
 * know something, so short-circuiting any of it would defeat the purpose.
 */

export interface SandboxTurn {
  role: 'customer' | 'ai';
  content: string;
  grounded?: boolean;
  similarity?: number;
  /** Figures the model stated that the knowledge base does not support. */
  unsupportedClaims?: string[];
  sources?: { title: string; heading?: string }[];
}

const requestSchema = z.object({
  employeeId: z.string().uuid(),
  message: z.string().trim().min(1, 'Type a message first.').max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['customer', 'ai']),
        content: z.string().max(4000),
      }),
    )
    .max(40),
});

export async function sendSandboxMessage(input: {
  employeeId: string;
  message: string;
  history: { role: 'customer' | 'ai'; content: string }[];
}): Promise<Result<SandboxTurn>> {
  const session = await requireSession();

  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check your message.'));
  }

  const supabase = await supabaseServer();

  const { data: employee } = await supabase
    .from('ai_employees')
    .select('id, name, languages, active_prompt_version_id')
    .eq('id', parsed.data.employeeId)
    .maybeSingle();

  if (!employee) {
    return err(appError('NOT_FOUND', 'That AI employee no longer exists.'));
  }

  const { data: promptVersion } = employee.active_prompt_version_id
    ? await supabase
        .from('prompt_versions')
        .select('system_prompt, greeting')
        .eq('id', employee.active_prompt_version_id)
        .maybeSingle()
    : { data: null };

  if (!promptVersion) {
    return err(
      appError(
        'VALIDATION',
        `${employee.name} has no script yet. Finish setup to generate one.`,
      ),
    );
  }

  const resolver = providers({
    platformDefaults: {
      openaiApiKey: serverEnv().OPENAI_API_KEY,
      openrouterApiKey: serverEnv().OPENROUTER_API_KEY,
    },
  });

  // --- Retrieve -----------------------------------------------------------
  let chunks: RetrievedChunk[] = [];
  try {
    const embedder = await resolver.embedding(session.tenantId);
    const embedded = await embedder.embed({ input: [parsed.data.message] });
    const vector = embedded.embeddings[0];

    if (vector) {
      const { data: hits } = await supabase.rpc('search_kb', {
        p_tenant_id: session.tenantId,
        p_query: parsed.data.message,
        // pgvector accepts its literal text form over the wire.
        p_embedding: `[${vector.join(',')}]`,
        p_limit: 6,
      });

      chunks = (hits ?? []).map((hit) => ({
        chunkId: hit.chunk_id,
        documentId: hit.document_id,
        title: hit.title,
        content: hit.content,
        metadata: (hit.metadata as RetrievedChunk['metadata']) ?? {},
        score: hit.score,
        similarity: hit.similarity,
      }));
    }
  } catch (cause) {
    console.error('[sandbox] retrieval failed', cause);
    return err(
      appError('PROVIDER_ERROR', 'We could not search your knowledge base just now.'),
    );
  }

  const assessment = assessGrounding(chunks, GROUNDING_CONFIDENCE_THRESHOLD);

  // --- Generate -----------------------------------------------------------
  let content: string;
  try {
    const llm = await resolver.llm(session.tenantId);
    const response = await llm.complete({
      messages: [
        {
          role: 'system',
          content: buildGroundedPrompt({
            basePrompt: promptVersion.system_prompt,
            assessment,
          }),
        },
        ...parsed.data.history.map((turn) => ({
          role: turn.role === 'customer' ? ('user' as const) : ('assistant' as const),
          content: turn.content,
        })),
        { role: 'user', content: parsed.data.message },
      ],
      maxTokens: 500,
      temperature: 0.6,
    });
    content = response.content.trim();
  } catch (cause) {
    console.error('[sandbox] generation failed', cause);
    return err(appError('PROVIDER_ERROR', 'The AI could not respond just now. Try again.'));
  }

  if (!content) {
    content = fallbackResponse(employee.languages[0] ?? 'en');
  }

  // --- Verify -------------------------------------------------------------
  //
  // Even a grounded response can contain an invented figure. Surfacing that in
  // sandbox is the entire value of this screen: the customer sees exactly
  // which numbers their AI made up, before a real prospect hears them.
  const claims = verifyClaims(content, assessment.chunks);

  const turn: SandboxTurn = {
    role: 'ai',
    content,
    grounded: assessment.grounded && claims.passed,
    similarity: assessment.confidence,
    ...(claims.unsupported.length > 0 && { unsupportedClaims: claims.unsupported }),
    sources: assessment.chunks.slice(0, 3).map((c) => ({
      title: c.title,
      ...(c.metadata.heading && { heading: c.metadata.heading }),
    })),
  };

  return ok(turn);
}
