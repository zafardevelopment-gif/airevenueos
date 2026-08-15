'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * Human takeover (screen 40, brief §7.14).
 *
 * Marks the conversation as owned by a human and records who. It does not
 * itself sever the media plane's control of the call — that requires the
 * media plane to observe this status change (via a Realtime subscription or
 * polling; not wired in this phase) and stop generating AI replies. This
 * action's job is the record of intent: who took over, when, and that they
 * are now responsible for the outcome. Wiring the media plane's live handoff
 * is the piece that needs a running call to actually exercise.
 */
export async function takeOverConversation(conversationId: string): Promise<Result<null>> {
  const session = await requireCapability('conversations.takeover');

  const parsed = z.string().uuid().safeParse(conversationId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown conversation.'));

  const supabase = await supabaseServer();

  const { error } = await supabase
    .from('conversations')
    .update({
      status: 'escalated',
      escalated_to: session.userId,
    } as never)
    .eq('id', parsed.data)
    .eq('tenant_id', session.tenantId);

  if (error) return err(appError('INTERNAL', 'We could not take over this call. Try again.'));

  revalidatePath('/live');
  revalidatePath(`/live/${parsed.data}`);
  return ok(null);
}

export async function endTakeover(conversationId: string): Promise<Result<null>> {
  await requireCapability('conversations.takeover');

  const parsed = z.string().uuid().safeParse(conversationId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown conversation.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('conversations')
    .update({ status: 'completed' } as never)
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not close this call.'));

  revalidatePath('/live');
  return ok(null);
}
