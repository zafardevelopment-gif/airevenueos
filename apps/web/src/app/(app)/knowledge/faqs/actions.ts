'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * FAQ review actions.
 *
 * Approval is what makes an answer usable — retrieval and the conversation
 * engine both filter on `is_approved`, so an unreviewed AI-written answer can
 * never reach a customer.
 */

export async function approveFaq(faqId: string): Promise<Result<null>> {
  await requireCapability('knowledge.manage');

  const parsed = z.string().uuid().safeParse(faqId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown FAQ.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('kb_faqs')
    .update({ is_approved: true })
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not approve that. Try again.'));

  revalidatePath('/knowledge/faqs');
  return ok(null);
}

export async function updateFaq(
  faqId: string,
  question: string,
  answer: string,
): Promise<Result<null>> {
  await requireCapability('knowledge.manage');

  const parsed = z
    .object({
      faqId: z.string().uuid(),
      question: z.string().trim().min(5, 'Write a fuller question.').max(300),
      answer: z.string().trim().min(10, 'Write a fuller answer.').max(2000),
    })
    .safeParse({ faqId, question, answer });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the wording.'));
  }

  const supabase = await supabaseServer();

  // Editing marks it human-authored and approved: a person has now read and
  // taken responsibility for the wording, which is the whole point of review.
  const { error } = await supabase
    .from('kb_faqs')
    .update({
      question: parsed.data.question,
      answer: parsed.data.answer,
      source: 'human',
      is_approved: true,
    })
    .eq('id', parsed.data.faqId);

  if (error) return err(appError('INTERNAL', 'We could not save that. Try again.'));

  revalidatePath('/knowledge/faqs');
  return ok(null);
}

export async function deleteFaq(faqId: string): Promise<Result<null>> {
  await requireCapability('knowledge.manage');

  const parsed = z.string().uuid().safeParse(faqId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown FAQ.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('kb_faqs')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not remove that. Try again.'));

  revalidatePath('/knowledge/faqs');
  return ok(null);
}
