'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

const upsertPlanSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Give the plan a name.').max(100),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/, 'Slug must be lowercase letters, numbers, and hyphens.'),
  billingCycle: z.enum(['monthly', 'annual']),
  basePrice: z.coerce.number().nonnegative(),
  pricePerEmployee: z.coerce.number().nonnegative().default(0),
  pricePerCallMinute: z.coerce.number().nonnegative().default(0),
  isActive: z.coerce.boolean().default(true),
  /**
   * Razorpay's own plan id.
   *
   * Validated on the prefix because the failure it prevents is expensive and
   * silent: a plan saved with a Razorpay *plan name*, or with a `price_` id
   * copied from Stripe, looks fine on this screen and only fails at the moment a
   * customer tries to pay. Blank is allowed — a plan with no provider link is
   * usable for trials, just not chargeable.
   */
  razorpayPlanId: z
    .string()
    .trim()
    .regex(/^plan_[A-Za-z0-9]+$/, 'A Razorpay plan id looks like plan_ABC123XYZ.')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});

export async function upsertPlan(formData: FormData): Promise<Result<{ id: string }>> {
  await requirePlatformAdmin();

  const parsed = upsertPlanSchema.safeParse({
    id: formData.get('id') || undefined,
    name: formData.get('name'),
    slug: formData.get('slug'),
    billingCycle: formData.get('billingCycle'),
    basePrice: formData.get('basePrice'),
    pricePerEmployee: formData.get('pricePerEmployee') || 0,
    pricePerCallMinute: formData.get('pricePerCallMinute') || 0,
    isActive: formData.get('isActive') === 'on',
    razorpayPlanId: formData.get('razorpayPlanId') || '',
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { data: plan, error } = await supabase
    .from('plans')
    .upsert(
      {
        ...(parsed.data.id ? { id: parsed.data.id } : {}),
        name: parsed.data.name,
        slug: parsed.data.slug,
        billing_cycle: parsed.data.billingCycle,
        base_price: parsed.data.basePrice,
        price_per_employee: parsed.data.pricePerEmployee,
        price_per_call_minute: parsed.data.pricePerCallMinute,
        is_active: parsed.data.isActive,
        /*
         * Written as a whole map rather than merged, because on an upsert we do
         * not have the existing row to merge into. Clearing the field therefore
         * clears the link — which is the intended way to take a plan out of
         * circulation for new checkouts without deactivating it for existing
         * subscribers.
         */
        provider_plan_ids: parsed.data.razorpayPlanId
          ? { razorpay: parsed.data.razorpayPlanId }
          : {},
      },
      { onConflict: 'slug' },
    )
    .select('id')
    .single();

  if (error || !plan) return err(appError('INTERNAL', 'We could not save that plan.'));

  revalidatePath('/admin/plans');
  return ok({ id: plan.id });
}
