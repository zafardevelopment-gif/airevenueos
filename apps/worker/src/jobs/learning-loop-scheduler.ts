import { serviceClient } from '../internal/service-client';

/**
 * Enqueues the learning loop for every tenant once a week.
 *
 * Weekly rather than daily: the insights engine's minimum sample sizes
 * (packages/core/src/intelligence/insights.ts) need enough volume to be
 * worth a human's review time, and re-running before a pilot tenant has
 * accumulated meaningfully new data would just repeat last week's insights.
 */
export function startLearningLoopScheduler(intervalMs = 6 * 60 * 60_000): () => void {
  let lastRunWeek: string | null = null;

  const check = () => {
    runIfNewWeek(lastRunWeek)
      .then((week) => {
        if (week) lastRunWeek = week;
      })
      .catch((cause: unknown) => {
        console.error('[learning-loop-scheduler] enqueue failed', cause);
      });
  };

  check();
  const timer = setInterval(check, intervalMs);
  return () => clearInterval(timer);
}

function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${weekNum}`;
}

async function runIfNewWeek(lastRunWeek: string | null): Promise<string | null> {
  const week = isoWeekKey(new Date());
  if (week === lastRunWeek) return null;

  const db = serviceClient();
  const { data: tenants } = await db.from('tenants').select('id').is('deleted_at', null);

  for (const tenant of tenants ?? []) {
    await db.from('jobs').insert({
      tenant_id: tenant.id,
      kind: 'learning_loop',
      payload: {},
    } as never);
  }

  return week;
}
