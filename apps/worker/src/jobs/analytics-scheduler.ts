import { serviceClient } from '../internal/service-client';

/**
 * Enqueues yesterday's analytics rollup for every tenant, once a day.
 *
 * Checks hourly rather than scheduling a precise midnight cron — at MVP
 * scale (see campaign-scheduler.ts for the same reasoning) a periodic check
 * that is idempotent per day is simpler than exact cron semantics, and
 * `enqueue_job`-style duplicate ticks are harmless: rolling up the same day
 * twice just re-upserts the same numbers.
 */
export function startAnalyticsScheduler(intervalMs = 60 * 60_000): () => void {
  let lastRolledDay: string | null = null;

  const check = () => {
    rollupIfNewDay(lastRolledDay)
      .then((rolledDay) => {
        if (rolledDay) lastRolledDay = rolledDay;
      })
      .catch((cause: unknown) => {
        console.error('[analytics-scheduler] rollup check failed', cause);
      });
  };

  check();
  const timer = setInterval(check, intervalMs);
  return () => clearInterval(timer);
}

async function rollupIfNewDay(lastRolledDay: string | null): Promise<string | null> {
  const yesterday = new Date();
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const day = yesterday.toISOString().slice(0, 10);

  if (day === lastRolledDay) return null;

  const db = serviceClient();
  const { data: tenants } = await db.from('tenants').select('id').is('deleted_at', null);

  for (const tenant of tenants ?? []) {
    await db.from('jobs').insert({
      tenant_id: tenant.id,
      kind: 'analytics_rollup',
      payload: { day },
    } as never);
  }

  return day;
}
