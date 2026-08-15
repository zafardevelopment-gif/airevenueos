import type { Metadata } from 'next';
import { BarList, Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'AI employee performance' };

/**
 * AI employee performance breakdown (screen 45).
 *
 * Grounding rate is computed here from the same rollup columns the analytics
 * overview uses (conversations_total / conversations_grounded), not
 * recomputed from raw turns — keeping every screen reading the same
 * pre-aggregated source of truth.
 */
export default async function EmployeePerformancePage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const since = new Date();
  since.setDate(since.getDate() - 30);

  const { data: dailyRows } = await supabase
    .from('analytics_daily')
    .select('dimension_id, calls, calls_connected, deals_won, deals_won_value, conversations_total, conversations_grounded')
    .eq('tenant_id', session.tenantId)
    .eq('dimension', 'employee')
    .gte('day', since.toISOString().slice(0, 10));

  const employeeIds = [...new Set((dailyRows ?? []).map((r) => r.dimension_id))];
  const { data: employees } =
    employeeIds.length > 0
      ? await supabase.from('ai_employees').select('id, name').in('id', employeeIds)
      : { data: [] };

  const nameById = new Map((employees ?? []).map((e) => [e.id, e.name]));

  const totals = new Map<
    string,
    { calls: number; connected: number; won: number; wonValue: number; convTotal: number; convGrounded: number }
  >();
  for (const row of dailyRows ?? []) {
    const entry = totals.get(row.dimension_id) ?? {
      calls: 0,
      connected: 0,
      won: 0,
      wonValue: 0,
      convTotal: 0,
      convGrounded: 0,
    };
    entry.calls += row.calls;
    entry.connected += row.calls_connected;
    entry.won += row.deals_won;
    entry.wonValue += Number(row.deals_won_value);
    entry.convTotal += row.conversations_total;
    entry.convGrounded += row.conversations_grounded;
    totals.set(row.dimension_id, entry);
  }

  const ranked = [...totals.entries()]
    .map(([id, t]) => ({
      label: nameById.get(id) ?? id,
      ...t,
      groundingRate: t.convTotal > 0 ? t.convGrounded / t.convTotal : null,
    }))
    .sort((a, b) => b.wonValue - a.wonValue);

  const groundingRanked = ranked
    .filter((r) => r.groundingRate !== null)
    .sort((a, b) => (a.groundingRate ?? 0) - (b.groundingRate ?? 0)); // worst first

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          AI employee performance
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Last 30 days.</p>
      </div>

      <Card>
        <CardHeader title="Revenue closed by employee" />
        <BarList
          rows={ranked.map((r) => ({ label: r.label, value: r.wonValue, hint: `${r.won} won` }))}
          valueFormatter={(v) => `₹${Math.round(v).toLocaleString('en-IN')}`}
        />
      </Card>

      <Card>
        <CardHeader title="Grounding rate — needs attention first" />
        <p className="m-0 mb-3 text-[13px] text-[var(--text-secondary)]">
          Share of AI turns backed by verified knowledge. A low rate means this employee is improvising —
          check its knowledge base coverage.
        </p>
        <BarList
          rows={groundingRanked.map((r) => ({
            label: r.label,
            value: Math.round((r.groundingRate ?? 0) * 100),
            hint: '%',
          }))}
        />
      </Card>
    </div>
  );
}
