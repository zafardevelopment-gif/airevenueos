import { serviceClient } from '../internal/service-client';

/**
 * Enqueues a usage-cap check for every tenant a few times a day.
 *
 * More frequent than the analytics/learning-loop schedulers — a cap breach
 * mid-month is time-sensitive (brief: "automatic throttling or notification
 * before overage"), so this checks every few hours rather than once a day.
 */
export function startUsageCapScheduler(intervalMs = 4 * 60 * 60_000): () => void {
  const check = () => {
    enqueueForAllTenants().catch((cause: unknown) => {
      console.error('[usage-cap-scheduler] enqueue failed', cause);
    });
  };

  check();
  const timer = setInterval(check, intervalMs);
  return () => clearInterval(timer);
}

async function enqueueForAllTenants(): Promise<void> {
  const db = serviceClient();
  const { data: tenants } = await db.from('tenants').select('id').is('deleted_at', null);

  for (const tenant of tenants ?? []) {
    await db.from('jobs').insert({
      tenant_id: tenant.id,
      kind: 'usage_cap_monitor',
      payload: {},
    } as never);
  }
}
