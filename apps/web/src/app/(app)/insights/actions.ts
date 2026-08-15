'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

const STATUSES = ['accepted', 'dismissed'] as const;

/**
 * Reviews an insight — the only write a client can make to `ai_insights`.
 *
 * The `protect_insight_content` trigger (migration 0016) blocks any change to
 * kind/title/body/evidence/confidence at the database layer regardless of
 * what this action sends, so this is enforcement-in-depth, not the only
 * guard: a client cannot fabricate what "the AI learned" even if this action
 * had a bug.
 */
export async function reviewInsight(insightId: string, status: 'accepted' | 'dismissed'): Promise<Result<null>> {
  const session = await requireCapability('insights.review');

  const parsed = z.object({ insightId: z.string().uuid(), status: z.enum(STATUSES) }).safeParse({ insightId, status });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown insight or status.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('ai_insights')
    .update({
      status: parsed.data.status,
      reviewed_by: session.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.insightId);

  if (error) return err(appError('INTERNAL', 'We could not update that insight.'));

  revalidatePath('/insights');
  return ok(null);
}
