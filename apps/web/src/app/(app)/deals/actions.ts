'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

const STAGES = ['discovery', 'proposal', 'negotiation', 'won', 'lost'] as const;

const createDealSchema = z.object({
  title: z.string().trim().min(1, 'Give the deal a title.').max(200),
  leadId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  value: z.coerce.number().nonnegative().optional(),
  currency: z.string().trim().length(3).toUpperCase().default('INR'),
});

export async function createDeal(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('leads.manage');

  const parsed = createDealSchema.safeParse({
    title: formData.get('title'),
    leadId: formData.get('leadId') || undefined,
    productId: formData.get('productId') || undefined,
    value: formData.get('value') || undefined,
    currency: formData.get('currency') || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { data: deal, error } = await supabase
    .from('deals')
    .insert({
      tenant_id: session.tenantId,
      title: parsed.data.title,
      lead_id: parsed.data.leadId ?? null,
      product_id: parsed.data.productId ?? null,
      value: parsed.data.value ?? null,
      currency: parsed.data.currency,
    })
    .select('id')
    .single();

  if (error || !deal) return err(appError('INTERNAL', 'We could not create that deal.'));

  revalidatePath('/deals');
  return ok({ id: deal.id });
}

/**
 * Moves a deal to a new stage.
 *
 * `won_at`/`lost_at` are stamped by the `stamp_deal_outcome` trigger, not set
 * here — this action only ever changes `stage`, so the timestamp cannot be
 * backdated or set independently of an actual stage transition.
 */
export async function moveDealStage(dealId: string, stage: string): Promise<Result<null>> {
  await requireCapability('leads.manage');

  const parsed = z
    .object({ dealId: z.string().uuid(), stage: z.enum(STAGES) })
    .safeParse({ dealId, stage });

  if (!parsed.success) return err(appError('VALIDATION', 'Unknown deal or stage.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('deals')
    .update({ stage: parsed.data.stage })
    .eq('id', parsed.data.dealId);

  if (error) return err(appError('INTERNAL', 'We could not move that deal.'));

  revalidatePath('/deals');
  return ok(null);
}
