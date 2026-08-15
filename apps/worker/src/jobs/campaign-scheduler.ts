import { serviceClient } from '../internal/service-client';

/**
 * Re-enqueues a `campaign_tick` job for every running campaign, on an
 * interval — this is what keeps campaigns advancing without a human
 * re-triggering them, and is deliberately separate from the job queue itself
 * (it is not a `JobHandler`, it is the thing that produces `campaign_tick`
 * jobs in the first place).
 *
 * A simple `setInterval` rather than a cron-style scheduler: at MVP scale
 * (tens of campaigns, not thousands) polling every campaign's status on a
 * fixed interval is simpler to reason about than a full scheduling service,
 * and ticks are cheap no-ops when a campaign is outside its window or out of
 * daily capacity (see campaign-tick.ts).
 */
export function startCampaignScheduler(intervalMs = 60_000): () => void {
  const timer = setInterval(() => {
    tickAllRunningCampaigns().catch((cause: unknown) => {
      console.error('[campaign-scheduler] tick cycle failed', cause);
    });
  }, intervalMs);

  // Run once immediately rather than waiting a full interval after startup.
  tickAllRunningCampaigns().catch((cause: unknown) => {
    console.error('[campaign-scheduler] initial tick failed', cause);
  });

  return () => clearInterval(timer);
}

async function tickAllRunningCampaigns(): Promise<void> {
  const db = serviceClient();

  const { data: campaigns } = await db
    .from('campaigns')
    .select('id, tenant_id')
    .eq('status', 'running')
    .is('deleted_at', null);

  for (const campaign of campaigns ?? []) {
    // Enqueued with an explicit tenant_id via direct insert rather than the
    // `enqueue_job` RPC — that RPC derives tenant from the caller's JWT,
    // which the scheduler (a service-role background loop) does not have.
    await db.from('jobs').insert({
      tenant_id: campaign.tenant_id,
      kind: 'campaign_tick',
      payload: { campaignId: campaign.id },
    } as never);
  }
}
