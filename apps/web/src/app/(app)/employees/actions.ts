'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError, generateOnboardingAssets } from '@arvo/core';
import { serverEnv } from '@arvo/config';
import { providers } from '@arvo/providers';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * AI employee lifecycle actions.
 *
 * Creating an employee also generates its first prompt version from the
 * tenant's own knowledge base — the brief's "never write a prompt" promise —
 * but that version is saved unapproved. `publish_prompt_version` (called
 * separately, once a human reviews it) is the only path that makes it live.
 */

const createEmployeeSchema = z.object({
  name: z.string().trim().min(1, 'Give your AI employee a name.').max(80),
  department: z.string().trim().max(100).optional(),
  languages: z.array(z.string()).min(1, 'Choose at least one language.'),
  channels: z.array(z.enum(['voice', 'whatsapp', 'email', 'sms'])).min(1, 'Choose at least one channel.'),
  tone: z.enum(['professional', 'friendly', 'consultative', 'direct']).default('consultative'),
  productIds: z.array(z.string().uuid()).default([]),
});

export async function createEmployee(
  formData: FormData,
): Promise<Result<{ id: string }>> {
  const session = await requireCapability('employees.manage');

  const parsed = createEmployeeSchema.safeParse({
    name: formData.get('name'),
    department: formData.get('department') || undefined,
    languages: formData.getAll('languages'),
    channels: formData.getAll('channels'),
    tone: formData.get('tone') || undefined,
    productIds: formData.getAll('productIds'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(
      appError('VALIDATION', issue?.message ?? 'Check the form and try again.', {
        ...(issue?.path[0] ? { field: String(issue.path[0]) } : {}),
      }),
    );
  }

  const supabase = await supabaseServer();

  const { data: employee, error: insertError } = await supabase
    .from('ai_employees')
    .insert({
      tenant_id: session.tenantId,
      name: parsed.data.name,
      department: parsed.data.department ?? null,
      languages: parsed.data.languages,
      channels: parsed.data.channels,
      personality: { tone: parsed.data.tone },
      status: 'draft',
    })
    .select('id')
    .single();

  if (insertError || !employee) {
    return err(appError('INTERNAL', 'We could not create that employee. Try again.'));
  }

  if (parsed.data.productIds.length > 0) {
    await supabase.from('employee_products').insert(
      parsed.data.productIds.map((productId) => ({
        tenant_id: session.tenantId,
        employee_id: employee.id,
        product_id: productId,
      })),
    );
  }

  await generateFirstScript(session.tenantId, employee.id, parsed.data.name);

  revalidatePath('/employees');
  return ok({ id: employee.id });
}

/**
 * Generates the employee's first prompt version from tenant knowledge.
 *
 * Best-effort: a generation failure leaves the employee in `draft` with no
 * script rather than failing the whole creation — the tenant can retry
 * generation from the employee detail page, and losing the employee record
 * over a transient LLM error would be worse.
 */
async function generateFirstScript(
  tenantId: string,
  employeeId: string,
  employeeName: string,
): Promise<void> {
  const supabase = await supabaseServer();

  const [{ data: tenant }, { data: products }, { data: documents }] = await Promise.all([
    supabase.from('tenants').select('name, industry, country, currency').eq('id', tenantId).single(),
    supabase
      .from('products')
      .select('name, description, pricing')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .limit(5),
    supabase
      .from('kb_chunks')
      .select('content')
      .eq('tenant_id', tenantId)
      .limit(20),
  ]);

  if (!tenant) return;

  const knowledgeExcerpt = (documents ?? []).map((d) => d.content).join('\n\n');
  if (knowledgeExcerpt.trim().length < 100) return; // generation requires real material

  // An admin-curated starting point for this industry, if one exists
  // (prompt_templates, migration 0018/screen 65) — passed as style
  // inspiration only, never as a source of facts (see the field's doc
  // comment in packages/core/src/onboarding/generation.ts).
  const { data: template } = await supabase
    .from('prompt_templates')
    .select('system_prompt')
    .eq('industry', tenant.industry)
    .eq('is_active', true)
    .limit(1)
    .maybeSingle();

  try {
    const resolver = providers({
      platformDefaults: {
        openaiApiKey: serverEnv().OPENAI_API_KEY,
        openrouterApiKey: serverEnv().OPENROUTER_API_KEY,
      },
    });
    const llm = await resolver.llm(tenantId);

    const result = await generateOnboardingAssets(
      {
        companyName: tenant.name,
        industry: tenant.industry,
        languages: ['en'],
        country: tenant.country,
        currency: tenant.currency,
        knowledgeExcerpt,
        products: (products ?? []).map((p) => ({
          name: p.name,
          ...(p.description && { description: p.description }),
        })),
        ...(template?.system_prompt && { templateHint: template.system_prompt }),
      },
      llm,
    );

    if (!result.ok) return;

    await supabase.from('prompt_versions').insert({
      tenant_id: tenantId,
      employee_id: employeeId,
      version: 1,
      system_prompt: result.value.systemPrompt,
      greeting: result.value.greeting,
      authored_by: 'ai_generated',
    });
  } catch (cause) {
    console.error('[employees] first-script generation failed', {
      employeeId,
      employeeName,
      cause,
    });
  }
}

export async function publishPromptVersion(
  versionId: string,
  note: string,
): Promise<Result<null>> {
  await requireCapability('employees.manage');

  const parsed = z
    .object({ versionId: z.string().uuid(), note: z.string().trim().max(500).optional() })
    .safeParse({ versionId, note: note || undefined });

  if (!parsed.success) return err(appError('VALIDATION', 'Could not publish that version.'));

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('publish_prompt_version', {
    p_version_id: parsed.data.versionId,
    p_note: parsed.data.note ?? null,
  });

  if (error) return err(appError('INTERNAL', 'We could not publish this version. Try again.'));

  revalidatePath('/employees');
  return ok(null);
}

const saveDraftSchema = z.object({
  employeeId: z.string().uuid(),
  systemPrompt: z.string().trim().min(50, 'The script needs more detail than that.').max(8000),
  greeting: z.string().trim().max(500).optional(),
  changeNote: z.string().trim().max(300).optional(),
});

export async function saveScriptDraft(formData: FormData): Promise<Result<{ versionId: string }>> {
  await requireCapability('employees.manage');

  const parsed = saveDraftSchema.safeParse({
    employeeId: formData.get('employeeId'),
    systemPrompt: formData.get('systemPrompt'),
    greeting: formData.get('greeting') || undefined,
    changeNote: formData.get('changeNote') || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the script and try again.'));
  }

  const supabase = await supabaseServer();

  const { data: employee } = await supabase
    .from('ai_employees')
    .select('tenant_id')
    .eq('id', parsed.data.employeeId)
    .single();

  if (!employee) return err(appError('NOT_FOUND', 'That employee no longer exists.'));

  const { data: version, error } = await supabase
    .from('prompt_versions')
    .insert({
      tenant_id: employee.tenant_id,
      employee_id: parsed.data.employeeId,
      version: 0, // server-assigned by app.next_prompt_version()
      system_prompt: parsed.data.systemPrompt,
      greeting: parsed.data.greeting ?? null,
      change_note: parsed.data.changeNote ?? null,
      authored_by: 'human',
    })
    .select('id')
    .single();

  if (error || !version) {
    return err(appError('INTERNAL', 'We could not save that draft. Try again.'));
  }

  revalidatePath(`/employees/${parsed.data.employeeId}`);
  return ok({ versionId: version.id });
}

export async function rollbackToVersion(versionId: string): Promise<Result<null>> {
  return publishPromptVersion(versionId, 'Rolled back to a previous version');
}
