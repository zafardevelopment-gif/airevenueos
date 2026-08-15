'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { VaultClient } from '@arvo/db';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { generateApiKey } from '@/lib/api-keys';

const SCOPES = ['read', 'write'] as const;

const createKeySchema = z.object({
  name: z.string().trim().min(1, 'Give the key a name.').max(100),
  scopes: z.array(z.enum(SCOPES)).min(1, 'Choose at least one scope.'),
});

export async function createApiKey(formData: FormData): Promise<Result<{ rawKey: string }>> {
  const session = await requireCapability('apikeys.manage');

  const parsed = createKeySchema.safeParse({
    name: formData.get('name'),
    scopes: formData.getAll('scopes'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const { rawKey, keyPrefix, keyHash } = generateApiKey();

  const supabase = await supabaseServer();
  const { error } = await supabase.from('api_keys').insert({
    tenant_id: session.tenantId,
    name: parsed.data.name,
    key_prefix: keyPrefix,
    key_hash: keyHash,
    scopes: parsed.data.scopes,
    created_by: session.userId,
  });

  if (error) return err(appError('INTERNAL', 'We could not create that key.'));

  revalidatePath('/settings/api-keys');
  return ok({ rawKey });
}

export async function revokeApiKey(keyId: string): Promise<Result<null>> {
  const session = await requireCapability('apikeys.manage');

  const parsed = z.object({ keyId: z.string().uuid() }).safeParse({ keyId });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown key.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', parsed.data.keyId)
    .eq('tenant_id', session.tenantId);

  if (error) return err(appError('INTERNAL', 'We could not revoke that key.'));

  revalidatePath('/settings/api-keys');
  return ok(null);
}

const createWebhookSchema = z.object({
  url: z.string().trim().url().refine((u) => u.startsWith('https://'), 'Webhook URLs must use HTTPS.'),
  events: z.array(z.string()).min(1, 'Choose at least one event.'),
});

export async function createWebhookEndpoint(formData: FormData): Promise<Result<null>> {
  const session = await requireCapability('apikeys.manage');

  const parsed = createWebhookSchema.safeParse({
    url: formData.get('url'),
    events: formData.getAll('events'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const signingSecret = crypto.randomUUID();
  const secretRef = await VaultClient.store(signingSecret, `webhook:${session.tenantId}:${parsed.data.url}`);

  const supabase = await supabaseServer();
  const { error } = await supabase.from('webhook_endpoints').insert({
    tenant_id: session.tenantId,
    url: parsed.data.url,
    events: parsed.data.events,
    secret_ref: secretRef,
  });

  if (error) return err(appError('INTERNAL', 'We could not register that webhook.'));

  revalidatePath('/settings/api-keys');
  return ok(null);
}

export async function deactivateWebhookEndpoint(endpointId: string): Promise<Result<null>> {
  const session = await requireCapability('apikeys.manage');

  const parsed = z.object({ endpointId: z.string().uuid() }).safeParse({ endpointId });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown webhook.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('webhook_endpoints')
    .update({ is_active: false })
    .eq('id', parsed.data.endpointId)
    .eq('tenant_id', session.tenantId);

  if (error) return err(appError('INTERNAL', 'We could not deactivate that webhook.'));

  revalidatePath('/settings/api-keys');
  return ok(null);
}
