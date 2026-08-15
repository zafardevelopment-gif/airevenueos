'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { VaultClient } from '@arvo/db';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

const CATEGORIES = ['llm', 'embedding', 'stt', 'tts', 'telephony', 'whatsapp', 'email', 'payments'] as const;

const upsertProviderConfigSchema = z.object({
  id: z.string().uuid().optional(),
  category: z.enum(CATEGORIES),
  provider: z.string().trim().min(1).max(100),
  model: z.string().trim().max(100).optional(),
  apiKey: z.string().trim().optional(),
  priority: z.coerce.number().int().default(0),
});

/**
 * Creates or updates a platform-default provider config.
 *
 * `tenant_id` is always null here — per-tenant overrides are a separate
 * (unbuilt) tenant-facing flow; this admin screen only manages the platform
 * defaults every tenant falls back to.
 */
export async function upsertProviderConfig(formData: FormData): Promise<Result<null>> {
  await requirePlatformAdmin();

  const parsed = upsertProviderConfigSchema.safeParse({
    id: formData.get('id') || undefined,
    category: formData.get('category'),
    provider: formData.get('provider'),
    model: formData.get('model') || undefined,
    apiKey: formData.get('apiKey') || undefined,
    priority: formData.get('priority') || 0,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  let secretRef: string | undefined;
  if (parsed.data.apiKey) {
    secretRef = await VaultClient.store(
      parsed.data.apiKey,
      `provider:${parsed.data.category}:${parsed.data.provider}`,
    );
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('provider_configs').upsert(
    {
      ...(parsed.data.id ? { id: parsed.data.id } : {}),
      tenant_id: null,
      category: parsed.data.category,
      provider: parsed.data.provider,
      model: parsed.data.model ?? null,
      priority: parsed.data.priority,
      ...(secretRef ? { secret_ref: secretRef } : {}),
    },
    { onConflict: 'tenant_id,category,provider' },
  );

  if (error) return err(appError('INTERNAL', 'We could not save that provider config.'));

  revalidatePath('/admin/providers');
  return ok(null);
}

export async function deactivateProviderConfig(id: string): Promise<Result<null>> {
  await requirePlatformAdmin();

  const parsed = z.object({ id: z.string().uuid() }).safeParse({ id });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown provider config.'));

  const supabase = await supabaseServer();
  const { error } = await supabase.from('provider_configs').update({ is_active: false }).eq('id', parsed.data.id);

  if (error) return err(appError('INTERNAL', 'We could not deactivate that config.'));

  revalidatePath('/admin/providers');
  return ok(null);
}
