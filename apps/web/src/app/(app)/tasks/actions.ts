'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requireCapability, requireSession, supabaseServer } from '@/lib/auth';

const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Give the task a title.').max(300),
  leadId: z.string().uuid().optional(),
  dueAt: z.string().optional(),
});

export async function createTask(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('leads.manage');

  const parsed = createTaskSchema.safeParse({
    title: formData.get('title'),
    leadId: formData.get('leadId') || undefined,
    dueAt: formData.get('dueAt') || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { data: task, error } = await supabase
    .from('tasks')
    .insert({
      tenant_id: session.tenantId,
      title: parsed.data.title,
      lead_id: parsed.data.leadId ?? null,
      due_at: parsed.data.dueAt ? new Date(parsed.data.dueAt).toISOString() : null,
      assigned_to: session.userId,
      created_by: session.userId,
    })
    .select('id')
    .single();

  if (error || !task) return err(appError('INTERNAL', 'We could not create that task.'));

  revalidatePath('/tasks');
  return ok({ id: task.id });
}

export async function completeTask(taskId: string): Promise<Result<null>> {
  await requireSession();

  const parsed = z.string().uuid().safeParse(taskId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown task.'));

  const supabase = await supabaseServer();
  const { error } = await supabase
    .from('tasks')
    .update({ status: 'completed' })
    .eq('id', parsed.data);

  if (error) return err(appError('INTERNAL', 'We could not update that task.'));

  revalidatePath('/tasks');
  return ok(null);
}
