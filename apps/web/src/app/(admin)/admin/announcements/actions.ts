'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1, 'Give the announcement a title.').max(200),
  body: z.string().trim().min(1, 'Write the announcement body.'),
  severity: z.enum(['info', 'warning', 'critical']),
  startsAt: z.string().trim().optional(),
  endsAt: z.string().trim().optional(),
});

export async function createAnnouncement(formData: FormData): Promise<Result<null>> {
  const session = await requirePlatformAdmin();

  const parsed = createAnnouncementSchema.safeParse({
    title: formData.get('title'),
    body: formData.get('body'),
    severity: formData.get('severity'),
    startsAt: formData.get('startsAt') || undefined,
    endsAt: formData.get('endsAt') || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('announcements').insert({
    title: parsed.data.title,
    body: parsed.data.body,
    severity: parsed.data.severity,
    starts_at: parsed.data.startsAt ? new Date(parsed.data.startsAt).toISOString() : null,
    ends_at: parsed.data.endsAt ? new Date(parsed.data.endsAt).toISOString() : null,
    created_by: session.userId,
  });

  if (error) return err(appError('INTERNAL', 'We could not publish that announcement.'));

  revalidatePath('/admin/announcements');
  return ok(null);
}
