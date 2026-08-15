import type { Metadata } from 'next';
import { BarList, Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Lead source performance' };

/**
 * Lead source performance breakdown (screen 46).
 *
 * `dimension_id` here is the raw `leads.source` string (not a foreign key),
 * so no name lookup is needed — unlike campaigns/products/employees.
 */
export default async function SourcePerformancePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const since = new Date();
  since.setDate(since.getDate() - 30);

  const { data: dailyRows } = await supabase
    .from('analytics_daily')
    .select('dimension_id, calls, deals_won, deals_won_value, deals_lost, conversations_total')
    .eq('tenant_id', session.tenantId)
    .eq('dimension', 'source')
    .gte('day', since.toISOString().slice(0, 10));

  const totals = new Map<string, { calls: number; won: number; wonValue: number; lost: number; conversations: number }>();
  for (const row of dailyRows ?? []) {
    const entry = totals.get(row.dimension_id) ?? { calls: 0, won: 0, wonValue: 0, lost: 0, conversations: 0 };
    entry.calls += row.calls;
    entry.won += row.deals_won;
    entry.wonValue += Number(row.deals_won_value);
    entry.lost += row.deals_lost;
    entry.conversations += row.conversations_total;
    totals.set(row.dimension_id, entry);
  }

  const ranked = [...totals.entries()]
    .map(([source, t]) => ({ label: source, ...t }))
    .sort((a, b) => b.wonValue - a.wonValue);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Lead source performance
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Last 30 days, revenue closed by source.</p>
      </div>

      <Card>
        <CardHeader title="Revenue closed by lead source" />
        <BarList
          rows={ranked.map((r) => ({ label: r.label, value: r.wonValue, hint: `${r.won} won / ${r.lost} lost` }))}
          valueFormatter={(v) => `₹${Math.round(v).toLocaleString('en-IN')}`}
        />
      </Card>

      <Card>
        <CardHeader title="Conversations by lead source" />
        <BarList rows={ranked.map((r) => ({ label: r.label, value: r.conversations }))} />
      </Card>
    </div>
  );
}
