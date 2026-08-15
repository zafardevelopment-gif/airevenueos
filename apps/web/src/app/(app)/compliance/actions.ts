'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError, lintTemplate } from '@arvo/core';
import { requireCapability, requireSession, supabaseServer } from '@/lib/auth';

/**
 * Channel state transitions.
 *
 * All of these delegate to `app.set_channel_state`, which re-checks readiness
 * and writes the audit row inside one transaction. Doing the readiness check
 * here instead would let a crafted request skip it.
 */

export async function setChannelLive(channelId: string): Promise<Result<null>> {
  await requireCapability('channels.manage');

  const parsed = z.string().uuid().safeParse(channelId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown channel.'));

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('set_channel_state', {
    p_channel_id: parsed.data,
    p_state: 'live',
    p_reason: 'Compliance checklist cleared',
  });

  if (error) {
    // The RPC raises with a specific message when readiness fails — that text
    // names what is missing, so it is worth surfacing rather than replacing
    // with something generic.
    return err(
      appError(
        'CHANNEL_NOT_LIVE',
        error.message.includes('not ready to go live')
          ? error.message.replace(/^.*not ready to go live:\s*/i, 'Still needed: ')
          : 'We could not take this channel live. Try again.',
      ),
    );
  }

  revalidatePath('/compliance');
  return ok(null);
}

export async function pauseChannel(
  channelId: string,
  reason: string,
): Promise<Result<null>> {
  await requireCapability('channels.manage');

  const parsed = z
    .object({ channelId: z.string().uuid(), reason: z.string().trim().min(1).max(500) })
    .safeParse({ channelId, reason });

  if (!parsed.success) return err(appError('VALIDATION', 'Give a reason for pausing.'));

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('set_channel_state', {
    p_channel_id: parsed.data.channelId,
    p_state: 'suspended',
    p_reason: parsed.data.reason,
  });

  if (error) return err(appError('INTERNAL', 'We could not pause this channel.'));

  revalidatePath('/compliance');
  return ok(null);
}

// ---------------------------------------------------------------------------
// DLT registration
// ---------------------------------------------------------------------------

const dltSchema = z.object({
  entityId: z.string().trim().min(1, 'Enter your Entity ID.').max(50),
  operator: z.string().trim().min(1, 'Choose an operator.').max(50),
});

/**
 * Records a DLT registration submission.
 *
 * TRAI's DLT platforms have no unified public API — registration itself
 * happens on the operator's DLT portal outside this product (setup guide
 * §3.2), so this action's job is tracking that a submission was made and
 * surfacing its status, not performing the registration itself. Approval
 * status updates arrive by whatever mechanism the operator's portal offers
 * (manual check for now); this is the same asynchronous-approval shape as
 * WhatsApp templates.
 */
export async function submitDltRegistration(formData: FormData): Promise<Result<null>> {
  const session = await requireCapability('compliance.manage');

  const parsed = dltSchema.safeParse({
    entityId: formData.get('entityId'),
    operator: formData.get('operator'),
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

  const { error } = await supabase.from('dlt_registrations').upsert(
    {
      tenant_id: session.tenantId,
      entity_id: parsed.data.entityId,
      operator: parsed.data.operator,
      status: 'submitted',
      submitted_at: new Date().toISOString(),
    },
    { onConflict: 'tenant_id' },
  );

  if (error) return err(appError('INTERNAL', 'We could not save this. Try again.'));

  revalidatePath('/compliance');
  return ok(null);
}

// ---------------------------------------------------------------------------
// WhatsApp templates
// ---------------------------------------------------------------------------

const templateSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z0-9_]{1,60}$/, 'Use only lowercase letters, numbers and underscores.'),
  category: z.enum(['utility', 'marketing']),
  body: z.string().trim().min(10, 'Write more than that.').max(1024),
});

export interface TemplateLintResult {
  issues: { severity: 'error' | 'warning'; message: string }[];
}

/** Lints without submitting — lets the UI show problems before the customer commits to a submission that costs a day's wait if rejected. */
export async function lintTemplateDraft(formData: FormData): Promise<Result<TemplateLintResult>> {
  await requireSession();

  const parsed = templateSchema.safeParse({
    name: formData.get('name'),
    category: formData.get('category'),
    body: formData.get('body'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the template.'));
  }

  const issues = lintTemplate(parsed.data);
  return ok({ issues });
}

export async function submitTemplate(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('channels.manage');

  const parsed = templateSchema.safeParse({
    name: formData.get('name'),
    category: formData.get('category'),
    body: formData.get('body'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the template.'));
  }

  const lint = lintTemplate(parsed.data);
  if (lint.some((i) => i.severity === 'error')) {
    return err(
      appError('VALIDATION', lint.find((i) => i.severity === 'error')!.message, {
        field: 'body',
      }),
    );
  }

  const supabase = await supabaseServer();

  const { data: channel } = await supabase
    .from('channels')
    .select('id')
    .eq('tenant_id', session.tenantId)
    .eq('kind', 'whatsapp')
    .maybeSingle();

  const { data: template, error } = await supabase
    .from('message_templates')
    .insert({
      tenant_id: session.tenantId,
      channel_id: channel?.id ?? null,
      name: parsed.data.name,
      category: parsed.data.category,
      body: parsed.data.body,
      status: 'submitted',
      submitted_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') {
      return err(appError('CONFLICT', 'A template with this name already exists.'));
    }
    return err(appError('INTERNAL', 'We could not submit this template. Try again.'));
  }
  if (!template) return err(appError('INTERNAL', 'We could not submit this template.'));

  revalidatePath('/compliance');
  return ok({ id: template.id });
}

// ---------------------------------------------------------------------------
// DPDP / GDPR data subject requests
// ---------------------------------------------------------------------------

const dataRequestSchema = z.object({
  subjectType: z.enum(['lead', 'user']),
  subjectId: z.string().uuid('Choose a valid record.'),
  kind: z.enum(['export', 'delete']),
});

/**
 * Files a data export or erasure request.
 *
 * Creates the record and enqueues the worker job; the actual gathering or
 * redaction happens in `apps/worker/src/jobs/data-request.ts`, since erasure
 * across several tables can take longer than a request-response cycle
 * comfortably allows and must not partially apply if interrupted mid-way.
 */
export async function createDataRequest(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('compliance.manage');

  const parsed = dataRequestSchema.safeParse({
    subjectType: formData.get('subjectType'),
    subjectId: formData.get('subjectId'),
    kind: formData.get('kind'),
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  const supabase = await supabaseServer();

  const { data: request, error } = await supabase
    .from('data_requests')
    .insert({
      tenant_id: session.tenantId,
      subject_type: parsed.data.subjectType,
      subject_id: parsed.data.subjectId,
      kind: parsed.data.kind,
      requested_by: session.userId,
    })
    .select('id')
    .single();

  if (error || !request) {
    return err(appError('INTERNAL', 'We could not file that request. Try again.'));
  }

  await supabase.rpc('enqueue_job', {
    p_kind: 'process_data_request',
    p_payload: { requestId: request.id },
  });

  revalidatePath('/compliance');
  return ok({ id: request.id });
}

/**
 * Returns a signed URL to a completed export artifact.
 *
 * Signed rather than a public link because the artifact contains personal
 * data — anyone with the URL could otherwise read it indefinitely.
 */
export async function getExportDownloadUrl(requestId: string): Promise<Result<{ url: string }>> {
  const session = await requireCapability('compliance.manage');

  const parsed = z.string().uuid().safeParse(requestId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown request.'));

  const supabase = await supabaseServer();
  const { data: request } = await supabase
    .from('data_requests')
    .select('artifact_url, status')
    .eq('id', parsed.data)
    .eq('tenant_id', session.tenantId)
    .maybeSingle();

  if (!request?.artifact_url || request.status !== 'completed') {
    return err(appError('NOT_FOUND', 'That export is not ready yet.'));
  }

  const { data, error } = await supabase.storage
    .from('knowledge')
    .createSignedUrl(request.artifact_url, 300); // 5 minutes — long enough to click through, short enough to limit exposure

  if (error || !data) return err(appError('INTERNAL', 'We could not create a download link.'));

  return ok({ url: data.signedUrl });
}
