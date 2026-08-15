import type { Metadata } from 'next';
import { StatTile, Card, CardHeader, BarList } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Platform analytics' };

/**
 * Platform-wide analytics (screen 66).
 *
 * Reads the same `analytics_daily` rollup every tenant's own analytics
 * screen reads (packages/worker's analytics-rollup job), just without a
 * `tenant_id` filter — the platform-admin RLS policy on `analytics_daily`
 * already permits this (`app.is_platform_admin() and not app.is_impersonating()`).
 */
export default async function AdminAnalyticsPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const since = new Date();
  since.setDate(since.getDate() - 30);

  const [{ data: dailyRows }, { count: tenantCount }, { count: activeTenantCount }] = await Promise.all([
    supabase
      .from('analytics_daily')
      .select('tenant_id, calls, calls_connected, meetings_booked, deals_won, deals_won_value, conversations_total')
      .eq('dimension', 'overall')
      .gte('day', since.toISOString().slice(0, 10)),
    supabase.from('tenants').select('id', { count: 'exact', head: true }).is('deleted_at', null),
    supabase.from('tenants').select('id', { count: 'exact', head: true }).eq('status', 'active').is('deleted_at', null),
  ]);

  const rows = dailyRows ?? [];
  const sum = (key: keyof NonNullable<typeof dailyRows>[number]) =>
    rows.reduce((acc, r) => acc + (Number(r[key]) || 0), 0);

  const totals = {
    calls: sum('calls'),
    callsConnected: sum('calls_connected'),
    meetingsBooked: sum('meetings_booked'),
    dealsWon: sum('deals_won'),
    dealsWonValue: sum('deals_won_value'),
  };

  const byTenant = new Map<string, number>();
  for (const row of rows) {
    byTenant.set(row.tenant_id, (byTenant.get(row.tenant_id) ?? 0) + Number(row.deals_won_value));
  }
  const tenantIds = [...byTenant.keys()];
  const { data: tenants } = tenantIds.length > 0 ? await supabase.from('tenants').select('id, name').in('id', tenantIds) : { data: [] };
  const nameByTenant = new Map((tenants ?? []).map((t) => [t.id, t.name]));

  const topTenants = [...byTenant.entries()]
    .map(([id, value]) => ({ label: nameByTenant.get(id) ?? id, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Platform analytics
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Last 30 days, across every tenant.</p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Tenants" value={tenantCount ?? 0} hint={`${activeTenantCount ?? 0} active`} />
        <StatTile label="Calls" value={totals.calls} hint={`${totals.callsConnected} connected`} />
        <StatTile label="Meetings booked" value={totals.meetingsBooked} />
        <StatTile label="Revenue closed" value={`₹${Math.round(totals.dealsWonValue).toLocaleString('en-IN')}`} hint={`${totals.dealsWon} deals`} />
      </div>

      <Card>
        <CardHeader title="Top tenants by revenue closed" />
        <BarList rows={topTenants} valueFormatter={(v) => `₹${Math.round(v).toLocaleString('en-IN')}`} />
      </Card>
    </div>
  );
}
