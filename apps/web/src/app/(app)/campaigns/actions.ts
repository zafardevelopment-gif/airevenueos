'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError, matchesFilter } from '@arvo/core';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * Campaign lifecycle actions.
 *
 * Starting a campaign snapshots its current lead filter into `campaign_leads`
 * rows rather than re-evaluating the filter live on every tick — a lead that
 * stops matching the filter after the campaign starts (say, its status
 * changes) should still be worked through to completion rather than dropped
 * mid-campaign, which live filtering would do.
 */

const createCampaignSchema = z.object({
  name: z.string().trim().min(1, 'Give the campaign a name.').max(200),
  employeeId: z.string().uuid('Choose an AI employee.'),
  productId: z.string().uuid().optional(),
  channel: z.enum(['whatsapp', 'email', 'voice', 'sms']),
  days: z.array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).min(1, 'Choose at least one day.'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  dailyLimit: z.coerce.number().int().positive().optional(),
  statusFilter: z.array(z.string()).optional(),
  minIntentScore: z.coerce.number().int().min(0).max(100).optional(),
});

export async function createCampaign(formData: FormData): Promise<Result<{ id: string }>> {
  const session = await requireCapability('campaigns.manage');

  const parsed = createCampaignSchema.safeParse({
    name: formData.get('name'),
    employeeId: formData.get('employeeId'),
    productId: formData.get('productId') || undefined,
    channel: formData.get('channel'),
    days: formData.getAll('days'),
    startTime: formData.get('startTime'),
    endTime: formData.get('endTime'),
    dailyLimit: formData.get('dailyLimit') || undefined,
    statusFilter: formData.getAll('statusFilter'),
    minIntentScore: formData.get('minIntentScore') || undefined,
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

  const { data: campaign, error } = await supabase
    .from('campaigns')
    .insert({
      tenant_id: session.tenantId,
      name: parsed.data.name,
      employee_id: parsed.data.employeeId,
      product_id: parsed.data.productId ?? null,
      channel: parsed.data.channel,
      schedule: {
        days: parsed.data.days,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        timezone: 'Asia/Kolkata',
      },
      daily_limit: parsed.data.dailyLimit ?? null,
      lead_filter: {
        ...(parsed.data.statusFilter?.length && { status: parsed.data.statusFilter }),
        ...(parsed.data.minIntentScore !== undefined && {
          minIntentScore: parsed.data.minIntentScore,
        }),
      },
    })
    .select('id')
    .single();

  if (error || !campaign) {
    return err(appError('INTERNAL', 'We could not create that campaign. Try again.'));
  }

  revalidatePath('/campaigns');
  return ok({ id: campaign.id });
}

/**
 * Populates `campaign_leads` from the campaign's filter and flips it to
 * running. Re-runnable: leads already in the working set are left alone
 * (`onConflict` no-op), so calling this again after adding new leads only
 * adds the newly-matching ones rather than resetting progress.
 */
export async function startCampaign(campaignId: string): Promise<Result<{ matched: number }>> {
  const session = await requireCapability('campaigns.manage');

  const parsed = z.string().uuid().safeParse(campaignId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown campaign.'));

  const supabase = await supabaseServer();

  const { data: campaign } = await supabase
    .from('campaigns')
    .select('lead_filter')
    .eq('id', parsed.data)
    .eq('tenant_id', session.tenantId)
    .maybeSingle();

  if (!campaign) return err(appError('NOT_FOUND', 'That campaign no longer exists.'));

  const { data: leads } = await supabase
    .from('leads')
    .select('id, status, temperature, source, intent_score')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .is('merged_into_id', null);

  const filter = campaign.lead_filter as {
    status?: string[];
    temperature?: string[];
    source?: string[];
    minIntentScore?: number;
  };

  const matched = (leads ?? []).filter((lead) =>
    matchesFilter(
      {
        status: lead.status,
        temperature: lead.temperature,
        source: lead.source,
        intentScore: lead.intent_score,
      },
      filter,
    ),
  );

  if (matched.length > 0) {
    await supabase.from('campaign_leads').upsert(
      matched.map((lead) => ({
        tenant_id: session.tenantId,
        campaign_id: parsed.data,
        lead_id: lead.id,
        next_attempt_at: new Date().toISOString(),
      })),
      { onConflict: 'campaign_id,lead_id', ignoreDuplicates: true },
    );
  }

  await supabase
    .from('campaigns')
    .update({ status: 'running' })
    .eq('id', parsed.data)
    .eq('tenant_id', session.tenantId);

  revalidatePath('/campaigns');
  revalidatePath(`/campaigns/${parsed.data}`);
  return ok({ matched: matched.length });
}

export async function pauseCampaign(campaignId: string): Promise<Result<null>> {
  await requireCapability('campaigns.manage');
  const parsed = z.string().uuid().safeParse(campaignId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown campaign.'));

  const supabase = await supabaseServer();
  await supabase.from('campaigns').update({ status: 'paused' }).eq('id', parsed.data);

  revalidatePath('/campaigns');
  revalidatePath(`/campaigns/${parsed.data}`);
  return ok(null);
}

export async function stopCampaign(campaignId: string): Promise<Result<null>> {
  await requireCapability('campaigns.manage');
  const parsed = z.string().uuid().safeParse(campaignId);
  if (!parsed.success) return err(appError('VALIDATION', 'Unknown campaign.'));

  const supabase = await supabaseServer();
  await supabase.from('campaigns').update({ status: 'stopped' }).eq('id', parsed.data);

  revalidatePath('/campaigns');
  revalidatePath(`/campaigns/${parsed.data}`);
  return ok(null);
}
