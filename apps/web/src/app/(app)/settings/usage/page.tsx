import type { Metadata } from 'next';
import { Card, CardHeader, BarList } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { UsageCapsList } from './usage-caps-list';

export const metadata: Metadata = { title: 'Usage & caps' };

const METRIC_LABELS: Record<string, string> = {
  llm_tokens_in: 'AI tokens (in)',
  llm_tokens_out: 'AI tokens (out)',
  embedding_tokens: 'Embedding tokens',
  stt_seconds: 'Speech-to-text seconds',
  tts_chars: 'Text-to-speech characters',
  call_seconds: 'Call seconds',
  whatsapp_sent: 'WhatsApp messages sent',
  email_sent: 'Emails sent',
  storage_bytes: 'Storage (bytes)',
};

/**
 * Usage meters & caps/alerts (screen 51).
 *
 * Caps are enforced by the worker's usage-cap-monitor job
 * (apps/worker/src/jobs/usage-cap-monitor.ts), checked every few hours — not
 * synchronously at the moment of spend, so a 'throttle' cap can be exceeded
 * by up to that check interval before the block takes effect. This is stated
 * plainly rather than implying real-time enforcement the schema doesn't
 * currently provide.
 */
export default async function UsagePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const monthStart = new Date();
  monthStart.setDate(1);

  const [{ data: usageRows }, { data: caps }] = await Promise.all([
    supabase
      .from('usage_daily')
      .select('metric, quantity')
      .eq('tenant_id', session.tenantId)
      .gte('day', monthStart.toISOString().slice(0, 10)),
    supabase.from('usage_caps').select('metric, monthly_limit, action, alert_threshold_pct').eq('tenant_id', session.tenantId),
  ]);

  const totals = new Map<string, number>();
  for (const row of usageRows ?? []) {
    totals.set(row.metric, (totals.get(row.metric) ?? 0) + Number(row.quantity));
  }

  const rows = [...totals.entries()]
    .map(([metric, value]) => ({ label: METRIC_LABELS[metric] ?? metric, value }))
    .sort((a, b) => b.value - a.value);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Usage & caps
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">This month so far, and any spend limits you've set.</p>
      </div>

      <Card>
        <CardHeader title="This month's usage" />
        <BarList rows={rows} />
      </Card>

      <Card>
        <CardHeader title="Caps & alerts" />
        <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
          Checked every few hours, not instantly — a "throttle" cap can be briefly exceeded before it takes effect.
        </p>
        <UsageCapsList
          caps={(caps ?? []).map((c) => ({ ...c, label: METRIC_LABELS[c.metric] ?? c.metric }))}
          metricOptions={Object.entries(METRIC_LABELS).map(([value, label]) => ({ value, label }))}
        />
      </Card>
    </div>
  );
}
