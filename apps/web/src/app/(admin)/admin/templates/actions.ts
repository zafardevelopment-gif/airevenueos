'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

const upsertTemplateSchema = z.object({
  id: z.string().uuid().optional(),
  industry: z.string().trim().min(1, 'Choose an industry.').max(100),
  name: z.string().trim().min(1, 'Give the template a name.').max(150),
  systemPrompt: z.string().trim().min(50, 'System prompt should be at least 50 characters.'),
  greeting: z.string().trim().max(500).optional(),
});

export async function upsertPromptTemplate(formData: FormData): Promise<Result<null>> {
  await requirePlatformAdmin();

  const parsed = upsertTemplateSchema.safeParse({
    id: formData.get('id') || undefined,
    industry: formData.get('industry'),
    name: formData.get('name'),
    systemPrompt: formData.get('systemPrompt'),
    greeting: formData.get('greeting') || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.from('prompt_templates').upsert({
    ...(parsed.data.id ? { id: parsed.data.id } : {}),
    industry: parsed.data.industry,
    name: parsed.data.name,
    system_prompt: parsed.data.systemPrompt,
    greeting: parsed.data.greeting ?? null,
  });

  if (error) return err(appError('INTERNAL', 'We could not save that template.'));

  revalidatePath('/admin/templates');
  return ok(null);
}

export async function deactivatePromptTemplate(id: string): Promise<Result<null>> {
  await requirePlatformAdmin();

  const parsed = z.object({ id: z.string().uuid() }).safeParse({ id });
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown template.'));

  const supabase = await supabaseServer();
  const { error } = await supabase.from('prompt_templates').update({ is_active: false }).eq('id', parsed.data.id);

  if (error) return err(appError('INTERNAL', 'We could not deactivate that template.'));

  revalidatePath('/admin/templates');
  return ok(null);
}
