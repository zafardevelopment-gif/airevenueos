'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireSession, supabaseServer } from '@/lib/auth';

const NOTIFICATION_KINDS = [
  'escalation', 'campaign_completed', 'template_rejected', 'usage_cap_alert',
] as const;

const setPreferenceSchema = z.object({
  kind: z.enum(NOTIFICATION_KINDS),
  inApp: z.coerce.boolean(),
  email: z.coerce.boolean(),
});

export async function setNotificationPreference(formData: FormData): Promise<Result<null>> {
  const session = await requireSession();

  const parsed = setPreferenceSchema.safeParse({
    kind: formData.get('kind'),
    inApp: formData.get('inApp') === 'on',
    email: formData.get('email') === 'on',
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('notification_preferences').upsert(
    {
      user_id: session.userId,
      kind: parsed.data.kind,
      in_app: parsed.data.inApp,
      email: parsed.data.email,
    },
    { onConflict: 'user_id,kind' },
  );

  if (error) return err(appError('INTERNAL', 'We could not save your preference.'));

  revalidatePath('/settings/notifications');
  return ok(null);
}
