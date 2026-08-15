'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireCapability, requireSession, supabaseServer } from '@/lib/auth';

/**
 * Company profile update.
 *
 * The capability check here is the app-tier guard; RLS `tenants_update` and
 * the `protect_tenant_status` trigger are the real enforcement. Note that
 * `status` is deliberately absent from the schema — a tenant cannot
 * un-suspend itself, and leaving the field out means a crafted request cannot
 * even attempt it.
 */
const schema = z.object({
  name: z.string().trim().min(2, 'Enter your company name.').max(200),
  websiteUrl: z
    .string()
    .trim()
    .url('Enter a full URL, like https://yourcompany.com')
    .or(z.literal(''))
    .optional(),
  country: z.string().trim().length(2).toUpperCase(),
  currency: z.string().trim().length(3).toUpperCase(),
  timezone: z.string().trim().min(1),
});

export async function updateCompanyProfile(formData: FormData): Promise<void> {
  const session = await requireCapability('tenant.update');

  const parsed = schema.safeParse({
    name: formData.get('name'),
    websiteUrl: formData.get('websiteUrl'),
    country: formData.get('country'),
    currency: formData.get('currency'),
    timezone: formData.get('timezone'),
  });

  if (!parsed.success) {
    // Server actions invoked directly from a <form action> cannot return a
    // value to the page. Phase 2 moves this to useActionState for inline
    // errors; for now an invalid submit is a no-op rather than a silent
    // partial write.
    return;
  }

  const supabase = await supabaseServer();
  await supabase
    .from('tenants')
    .update({
      name: parsed.data.name,
      website_url: parsed.data.websiteUrl || null,
      country: parsed.data.country,
      currency: parsed.data.currency,
      timezone: parsed.data.timezone,
    })
    .eq('id', session.tenantId);

  revalidatePath('/settings');
}

/**
 * Updates the signed-in user's own profile.
 *
 * Only `full_name` is writable. Role, tenant and platform-admin flag are all
 * absent from the schema by design — the `protect_role_escalation` trigger
 * would reject them anyway, but not offering them means a crafted request
 * cannot even attempt privilege escalation through this path.
 */
export async function updateOwnProfile(formData: FormData): Promise<void> {
  const session = await requireSession();

  const parsed = z
    .object({ fullName: z.string().trim().min(1).max(120) })
    .safeParse({ fullName: formData.get('fullName') });

  if (!parsed.success) return;

  const supabase = await supabaseServer();
  await supabase
    .from('user_profiles')
    .update({ full_name: parsed.data.fullName })
    .eq('id', session.userId);

  revalidatePath('/settings/profile');
}
