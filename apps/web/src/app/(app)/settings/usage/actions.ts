'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, supabaseServer } from '@/lib/auth';

const METRICS = [
  'llm_tokens_in', 'llm_tokens_out', 'embedding_tokens',
  'stt_seconds', 'tts_chars', 'call_seconds',
  'whatsapp_sent', 'email_sent', 'storage_bytes',
] as const;

const setCapSchema = z.object({
  metric: z.enum(METRICS),
  monthlyLimit: z.coerce.number().positive('Set a limit greater than zero.'),
  action: z.enum(['notify', 'throttle']),
  alertThresholdPct: z.coerce.number().int().min(1).max(100),
});

export async function setUsageCap(formData: FormData): Promise<Result<null>> {
  const session = await requireCapability('billing.manage');

  const parsed = setCapSchema.safeParse({
    metric: formData.get('metric'),
    monthlyLimit: formData.get('monthlyLimit'),
    action: formData.get('action'),
    alertThresholdPct: formData.get('alertThresholdPct'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('usage_caps').upsert(
    {
      tenant_id: session.tenantId,
      metric: parsed.data.metric,
      monthly_limit: parsed.data.monthlyLimit,
      action: parsed.data.action,
      alert_threshold_pct: parsed.data.alertThresholdPct,
      alert_sent_at: null,
    },
    { onConflict: 'tenant_id,metric' },
  );

  if (error) return err(appError('INTERNAL', 'We could not save that cap.'));

  revalidatePath('/settings/usage');
  return ok(null);
}

export async function removeUsageCap(metric: string): Promise<Result<null>> {
  const session = await requireCapability('billing.manage');

  const parsed = z.object({ metric: z.enum(METRICS) }).safeParse({ metric });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown metric.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('usage_caps')
    .delete()
    .eq('tenant_id', session.tenantId)
    .eq('metric', parsed.data.metric);

  if (error) return err(appError('INTERNAL', 'We could not remove that cap.'));

  revalidatePath('/settings/usage');
  return ok(null);
}
