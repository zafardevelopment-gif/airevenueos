'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireSession, supabaseServer } from '@/lib/auth';

/**
 * A user marks their own notification read via RLS's `notifications_mark_read`
 * policy — scoped to `user_id = current_user_id()`, so this action cannot be
 * used to mark someone else's notification read even if a stale id were
 * somehow submitted.
 */
export async function markNotificationRead(notificationId: string): Promise<Result<null>> {
  await requireSession();

  const parsed = z.string().uuid().safeParse(notificationId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown notification.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not update that.'));

  revalidatePath('/notifications');
  return ok(null);
}

export async function markAllNotificationsRead(): Promise<Result<null>> {
  const session = await requireSession();

  const supabase = await supabaseServer();
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', session.userId)
    .is('read_at', null);

  revalidatePath('/notifications');
  return ok(null);
}
