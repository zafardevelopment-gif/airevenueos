import type { Metadata } from 'next';
import { BarList, Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Campaign performance' };

/**
 * Campaign performance breakdown (screen 43).
 *
 * Reads `analytics_daily` filtered to `dimension = 'campaign'` — one row per
 * campaign per day, already aggregated by the rollup job — then sums the
 * last 30 days per campaign in this request rather than in SQL, since the
 * row count here (campaigns × 30) is small enough that a second aggregation
 * pass in SQL would not be worth the extra round trip.
 */
export default async function CampaignPerformancePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const since = new Date();
  since.setDate(since.getDate() - 30);

  const { data: dailyRows } = await supabase
    .from('analytics_daily')
    .select('dimension_id, calls, calls_connected, meetings_booked, deals_won, deals_won_value')
    .eq('tenant_id', session.tenantId)
    .eq('dimension', 'campaign')
    .gte('day', since.toISOString().slice(0, 10));

  const campaignIds = [...new Set((dailyRows ?? []).map((r) => r.dimension_id))];
  const { data: campaigns } =
    campaignIds.length > 0
      ? await supabase.from('campaigns').select('id, name').in('id', campaignIds)
      : { data: [] };

  const nameById = new Map((campaigns ?? []).map((c) => [c.id, c.name]));

  const totals = new Map<string, { calls: number; connected: number; meetings: number; won: number; wonValue: number }>();
  for (const row of dailyRows ?? []) {
    const entry = totals.get(row.dimension_id) ?? { calls: 0, connected: 0, meetings: 0, won: 0, wonValue: 0 };
    entry.calls += row.calls;
    entry.connected += row.calls_connected;
    entry.meetings += row.meetings_booked;
    entry.won += row.deals_won;
    entry.wonValue += Number(row.deals_won_value);
    totals.set(row.dimension_id, entry);
  }

  const ranked = [...totals.entries()]
    .map(([id, t]) => ({ label: nameById.get(id) ?? id, ...t }))
    .sort((a, b) => b.wonValue - a.wonValue);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Campaign performance
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Last 30 days, ranked by revenue closed.</p>
      </div>

      <Card>
        <CardHeader title="Revenue closed by campaign" />
        <BarList
          rows={ranked.map((r) => ({ label: r.label, value: r.wonValue, hint: `${r.won} won` }))}
          valueFormatter={(v) => `₹${Math.round(v).toLocaleString('en-IN')}`}
        />
      </Card>

      <Card>
        <CardHeader title="Calls placed by campaign" />
        <BarList rows={ranked.map((r) => ({ label: r.label, value: r.calls, hint: `${r.connected} connected` }))} />
      </Card>

      <Card>
        <CardHeader title="Meetings booked by campaign" />
        <BarList rows={ranked.map((r) => ({ label: r.label, value: r.meetings }))} />
      </Card>
    </div>
  );
}
