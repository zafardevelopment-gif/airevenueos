import { evaluateUsageCap } from '@arvo/core';
import { serviceClient } from '../internal/service-client';
import type { JobHandler } from '../queue';

/**
 * Usage cap monitor.
 *
 * Enqueued periodically per tenant (see usage-cap-scheduler.ts). Sums the
 * current calendar month's `usage_daily` rows per metric, compares against
 * any `usage_caps` row the tenant configured, and either raises a
 * notification (action = 'notify') or writes a hard-stop flag other jobs can
 * check (action = 'throttle') — the actual enforcement of a throttle happens
 * at the point of spend (e.g. campaign-tick.ts checking before it dials),
 * this job only decides and records the state, per the outbound guard's
 * existing `usage.capExceeded` input contract
 * (packages/core/src/compliance/outbound-guard.ts).
 */
export const usageCapMonitor: JobHandler = async (job) => {
  const db = serviceClient();

  const { data: caps } = await db
    .from('usage_caps')
    .select('metric, monthly_limit, action, alert_threshold_pct, alert_sent_at')
    .eq('tenant_id', job.tenant_id);

  if (!caps || caps.length === 0) return;

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const { data: usageRows } = await db
    .from('usage_daily')
    .select('metric, quantity')
    .eq('tenant_id', job.tenant_id)
    .gte('day', monthStart.toISOString().slice(0, 10));

  const usageByMetric = new Map<string, number>();
  for (const row of usageRows ?? []) {
    usageByMetric.set(row.metric, (usageByMetric.get(row.metric) ?? 0) + Number(row.quantity));
  }

  for (const cap of caps) {
    const currentUsage = usageByMetric.get(cap.metric) ?? 0;

    // An alert from a previous billing month does not suppress this month's
    // — otherwise a tenant that got one alert in January would never be
    // warned again for the rest of the year.
    const alertStillCurrent = cap.alert_sent_at ? new Date(cap.alert_sent_at) >= monthStart : false;

    const decision = evaluateUsageCap(currentUsage, {
      monthlyLimit: Number(cap.monthly_limit),
      action: cap.action as 'notify' | 'throttle',
      alertThresholdPct: cap.alert_threshold_pct,
      alertAlreadySent: alertStillCurrent,
    });

    if (decision.shouldSendAlert) {
      await db.from('notifications').insert({
        tenant_id: job.tenant_id,
        kind: 'usage_cap_alert',
        title: `${cap.metric.replace(/_/g, ' ')} usage at ${Math.round(decision.usedPct * 100)}% of this month's cap`,
        body:
          cap.action === 'throttle'
            ? 'Usage will stop once the cap is reached.'
            : 'This is a notice only — usage will keep flowing past the cap.',
        severity: decision.usedPct >= 1 ? 'critical' : 'warning',
      } as never);

      await db
        .from('usage_caps')
        .update({ alert_sent_at: new Date().toISOString() } as never)
        .eq('tenant_id', job.tenant_id)
        .eq('metric', cap.metric);
    }
  }
};
