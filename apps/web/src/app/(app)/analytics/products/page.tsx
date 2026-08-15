import type { Metadata } from 'next';
import { BarList, Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Product performance' };

/** Product performance breakdown (screen 44). Same shape as campaign performance. */
export default async function ProductPerformancePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const since = new Date();
  since.setDate(since.getDate() - 30);

  const { data: dailyRows } = await supabase
    .from('analytics_daily')
    .select('dimension_id, deals_won, deals_won_value, deals_lost')
    .eq('tenant_id', session.tenantId)
    .eq('dimension', 'product')
    .gte('day', since.toISOString().slice(0, 10));

  const productIds = [...new Set((dailyRows ?? []).map((r) => r.dimension_id))];
  const { data: products } =
    productIds.length > 0
      ? await supabase.from('products').select('id, name').in('id', productIds)
      : { data: [] };

  const nameById = new Map((products ?? []).map((p) => [p.id, p.name]));

  const totals = new Map<string, { won: number; wonValue: number; lost: number }>();
  for (const row of dailyRows ?? []) {
    const entry = totals.get(row.dimension_id) ?? { won: 0, wonValue: 0, lost: 0 };
    entry.won += row.deals_won;
    entry.wonValue += Number(row.deals_won_value);
    entry.lost += row.deals_lost;
    totals.set(row.dimension_id, entry);
  }

  const ranked = [...totals.entries()]
    .map(([id, t]) => ({ label: nameById.get(id) ?? id, ...t }))
    .sort((a, b) => b.wonValue - a.wonValue);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Product performance
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Last 30 days, revenue closed by product.
        </p>
      </div>

      <Card>
        <CardHeader title="Revenue closed by product" />
        <BarList
          rows={ranked.map((r) => ({ label: r.label, value: r.wonValue, hint: `${r.won} won / ${r.lost} lost` }))}
          valueFormatter={(v) => `₹${Math.round(v).toLocaleString('en-IN')}`}
        />
      </Card>
    </div>
  );
}
