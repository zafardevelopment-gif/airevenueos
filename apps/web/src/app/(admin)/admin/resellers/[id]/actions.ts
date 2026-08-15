'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

const setMarkupSchema = z.object({
  tenantId: z.string().uuid(),
  markupType: z.enum(['percent', 'fixed']),
  markupValue: z.coerce.number().nonnegative(),
  brandName: z.string().trim().max(200).optional(),
  supportEmail: z.string().trim().email().optional().or(z.literal('')),
});

export async function setResellerMarkup(formData: FormData): Promise<Result<null>> {
  await requirePlatformAdmin();

  const parsed = setMarkupSchema.safeParse({
    tenantId: formData.get('tenantId'),
    markupType: formData.get('markupType'),
    markupValue: formData.get('markupValue'),
    brandName: formData.get('brandName') || undefined,
    supportEmail: formData.get('supportEmail') || '',
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('reseller_configs').upsert(
    {
      tenant_id: parsed.data.tenantId,
      markup_type: parsed.data.markupType,
      markup_value: parsed.data.markupValue,
      brand_name: parsed.data.brandName ?? null,
      support_email: parsed.data.supportEmail || null,
    },
    { onConflict: 'tenant_id' },
  );

  if (error) return err(appError('INTERNAL', 'We could not save that markup configuration.'));

  revalidatePath(`/admin/resellers/${parsed.data.tenantId}`);
  return ok(null);
}
