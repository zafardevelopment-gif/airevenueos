import { isWithinSchedule, remainingDailyCapacity, decideRetry, assignAbVariant } from '@arvo/core';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * Campaign tick — dispatches due leads for one campaign.
 *
 * Enqueued on a recurring schedule per active campaign (the worker's own
 * scheduler, not shown here, re-enqueues this job periodically for every
 * `status = 'running'` campaign). Each tick: checks the schedule window,
 * checks daily capacity, claims a batch of due leads, and starts a
 * conversation/message for each — the same `process_message` pipeline every
 * other channel already uses, so a campaign send is not a special code path
 * that could drift from the guard-checked one.
 *
 * This job intentionally does the minimum per tick and re-schedules itself
 * for the next batch rather than looping through an entire campaign's lead
 * list in one job run — a campaign with ten thousand leads must not become
 * one job holding a worker slot for however long that takes.
 */

export interface CampaignTickPayload {
  campaignId: string;
}

const BATCH_SIZE = 20;

class NonRetryableJobError extends Error {
  readonly retryable = false;
}

export const campaignTick: JobHandler = async (job) => {
  const payload = job.payload as unknown as CampaignTickPayload;
  const db = serviceClient();

  const { data: campaign } = await db
    .from('campaigns')
    .select('*')
    .eq('id', payload.campaignId)
    .eq('tenant_id', job.tenant_id)
    .maybeSingle();

  if (!campaign) {
    throw new NonRetryableJobError(`Campaign ${payload.campaignId} not found`);
  }

  if (campaign.status !== 'running') {
    return; // Paused/stopped between enqueue and run — not an error, just stale.
  }

  const schedule = campaign.schedule as {
    days?: string[];
    startTime?: string;
    endTime?: string;
    timezone?: string;
  };

  if (
    !schedule.days ||
    !isWithinSchedule(
      {
        days: schedule.days,
        startTime: schedule.startTime ?? '09:00',
        endTime: schedule.endTime ?? '19:00',
        timezone: schedule.timezone ?? 'Asia/Kolkata',
      },
      new Date(),
    )
  ) {
    return; // Outside the window — the next scheduled tick will check again.
  }

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const { count: sentToday } = await db
    .from('campaign_leads')
    .select('lead_id', { count: 'exact', head: true })
    .eq('campaign_id', campaign.id)
    .gte('last_attempt_at', todayStart.toISOString());

  const capacity = remainingDailyCapacity(campaign.daily_limit, sentToday ?? 0);
  if (capacity <= 0) return;

  const batchLimit = Math.min(BATCH_SIZE, capacity === Infinity ? BATCH_SIZE : capacity);

  const { data: dueLeads } = await db
    .from('campaign_leads')
    .select('*')
    .eq('campaign_id', campaign.id)
    .eq('state', 'pending')
    .lte('next_attempt_at', new Date().toISOString())
    .order('next_attempt_at')
    .limit(batchLimit);

  if (!dueLeads?.length) return;

  const retryPolicy = campaign.retry_policy as { maxAttempts?: number; backoffHours?: number[] };

  for (const campaignLead of dueLeads) {
    try {
      await dispatchOne(job.tenant_id, campaign, campaignLead);
    } catch (cause) {
      console.error('[campaign-tick] dispatch failed for one lead', {
        campaignId: campaign.id,
        leadId: campaignLead.lead_id,
        cause,
      });

      const decision = decideRetry(
        campaignLead.attempt_count + 1,
        {
          maxAttempts: retryPolicy.maxAttempts ?? 3,
          backoffHours: retryPolicy.backoffHours ?? [4, 24, 72],
        },
        new Date(),
      );

      await db
        .from('campaign_leads')
        .update({
          attempt_count: campaignLead.attempt_count + 1,
          last_attempt_at: new Date().toISOString(),
          state: decision.shouldRetry ? 'pending' : 'failed',
          next_attempt_at: decision.nextAttemptAt?.toISOString() ?? null,
          skip_reason: decision.exhaustedReason ?? null,
        } as never)
        .eq('campaign_id', campaign.id)
        .eq('lead_id', campaignLead.lead_id);
    }
  }
};

interface CampaignRow {
  id: string;
  employee_id: string | null;
  channel: string;
  is_sandbox: boolean;
}

interface CampaignLeadRow {
  lead_id: string;
  attempt_count: number;
}

/**
 * Starts (or reuses) a conversation for one lead and hands off to
 * `process_message` — the same entry point WhatsApp/email webhooks use, so a
 * campaign-originated conversation is indistinguishable in the conversation
 * engine's eyes from any other, and the outbound guard applies identically.
 */
async function dispatchOne(
  tenantId: string,
  campaign: CampaignRow,
  campaignLead: CampaignLeadRow,
): Promise<void> {
  if (!campaign.employee_id) {
    throw new Error('Campaign has no assigned employee');
  }

  const db = serviceClient();

  const { data: lead } = await db
    .from('leads')
    .select('id, is_dnd')
    .eq('tenant_id', tenantId)
    .eq('id', campaignLead.lead_id)
    .maybeSingle();

  if (!lead) {
    await markSkipped(campaign.id, campaignLead.lead_id, 'Lead no longer exists');
    return;
  }

  const { data: conversation, error } = await db
    .from('conversations')
    .insert({
      tenant_id: tenantId,
      lead_id: lead.id,
      employee_id: campaign.employee_id,
      campaign_id: campaign.id,
      channel: campaign.channel as never,
      direction: 'outbound',
      is_sandbox: campaign.is_sandbox,
    })
    .select('id')
    .single();

  if (error || !conversation) {
    throw new Error(`Failed to create conversation: ${error?.message}`);
  }

  // If this employee has a running A/B test for this campaign (or for all of
  // its traffic, when a test has no campaign_id), assign this conversation to
  // whichever variant currently has fewer conversations — see
  // packages/core/src/campaigns/ab-assignment.ts. Assignment must happen at
  // conversation creation, not later, since it determines which prompt
  // version this conversation's replies are generated from for its entire
  // lifetime.
  const promptVersionId = await assignAbTestVariant(db, tenantId, campaign, conversation.id);

  // The opening message for an outbound campaign touch comes from the
  // employee's greeting, not a customer utterance — process_message expects
  // an "incoming" text to react to, so the greeting is passed as if it were
  // the turn to open with. This mirrors how a human sales rep opens a call:
  // there is no "customer message" yet, just the opener.
  let activePromptVersionId = promptVersionId;
  if (!activePromptVersionId) {
    const { data: employee } = await db
      .from('ai_employees')
      .select('active_prompt_version_id')
      .eq('id', campaign.employee_id)
      .single();
    activePromptVersionId = employee?.active_prompt_version_id ?? null;
  }

  const { data: promptVersion } = activePromptVersionId
    ? await db.from('prompt_versions').select('greeting').eq('id', activePromptVersionId).single()
    : { data: null };

  await db.rpc('enqueue_job', {
    p_kind: 'process_message',
    p_payload: {
      conversationId: conversation.id,
      incomingText: promptVersion?.greeting ?? '(campaign opener)',
    },
  });

  await db
    .from('campaign_leads')
    .update({
      attempt_count: campaignLead.attempt_count + 1,
      last_attempt_at: new Date().toISOString(),
      state: 'done',
      next_attempt_at: null,
    } as never)
    .eq('campaign_id', campaign.id)
    .eq('lead_id', campaignLead.lead_id);
}

async function markSkipped(campaignId: string, leadId: string, reason: string): Promise<void> {
  await serviceClient()
    .from('campaign_leads')
    .update({ state: 'skipped', skip_reason: reason } as never)
    .eq('campaign_id', campaignId)
    .eq('lead_id', leadId);
}

/**
 * Assigns a newly-created conversation to a running A/B test's variant, if
 * one applies to this campaign's employee — writes the `prompt_ab_assignments`
 * row and returns the variant's prompt_version_id, or null if no test is
 * running. Closes the gap flagged since Phase 7: `prompt_ab_assignments` had
 * no writer, so every A/B test screen showed zero real conversations.
 *
 * A test with `campaign_id = null` applies to all of an employee's traffic;
 * one with a specific `campaign_id` applies only to that campaign. If both
 * exist for the same employee, the campaign-specific one wins — a test
 * scoped to a single campaign is a more specific choice than a
 * standing test across everything that employee sends.
 */
async function assignAbTestVariant(
  db: ReturnType<typeof serviceClient>,
  tenantId: string,
  campaign: CampaignRow,
  conversationId: string,
): Promise<string | null> {
  if (!campaign.employee_id) return null;

  const { data: tests } = await db
    .from('prompt_ab_tests')
    .select('id, campaign_id, variant_a_version_id, variant_b_version_id')
    .eq('tenant_id', tenantId)
    .eq('employee_id', campaign.employee_id)
    .eq('status', 'running');

  const test =
    (tests ?? []).find((t) => t.campaign_id === campaign.id) ??
    (tests ?? []).find((t) => t.campaign_id === null);

  if (!test) return null;

  const { count: variantACount } = await db
    .from('prompt_ab_assignments')
    .select('conversation_id', { count: 'exact', head: true })
    .eq('test_id', test.id)
    .eq('variant', 'a');

  const { count: variantBCount } = await db
    .from('prompt_ab_assignments')
    .select('conversation_id', { count: 'exact', head: true })
    .eq('test_id', test.id)
    .eq('variant', 'b');

  const variant = assignAbVariant({
    variantACount: variantACount ?? 0,
    variantBCount: variantBCount ?? 0,
  });

  await db.from('prompt_ab_assignments').insert({
    tenant_id: tenantId,
    test_id: test.id,
    conversation_id: conversationId,
    variant,
  } as never);

  const promptVersionId = variant === 'a' ? test.variant_a_version_id : test.variant_b_version_id;

  await db
    .from('conversations')
    .update({ prompt_version_id: promptVersionId } as never)
    .eq('id', conversationId);

  return promptVersionId;
}
