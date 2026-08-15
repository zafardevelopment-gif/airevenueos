import type { Metadata } from 'next';
import Link from 'next/link';
import { StatTile, Card, CardHeader } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Analytics' };

/**
 * Analytics overview (screen 42) — also serves as the CEO Dashboard the
 * brief describes as "a single page" (§ CEO Dashboard) rather than a
 * separate screen: the brief lists no distinct screen number for it, and its
 * metric list (Revenue, Active AI Employees, Calls Running, Meetings Booked,
 * Sales Closed, Pipeline Value, Conversion Rate, Hot Leads, Pending
 * Follow-ups) is a superset of what this rollup already tracks, so a second
 * near-identical page would just be this one with different labels.
 *
 * ROI/CAC are the two brief-listed metrics NOT shown here — both require
 * cost data (ad spend, per-tenant billing cost) that Phase 8 (billing) has
 * not landed yet, so they are omitted rather than shown as a fabricated 0.
 *
 * Reads only the last 30 days of `analytics_daily` (dimension='overall'),
 * written by the daily rollup worker job — never queries raw conversation
 * tables directly, so this page's cost does not grow with tenant history.
 */
export default async function AnalyticsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const since = new Date();
  since.setDate(since.getDate() - 30);
  const sinceDay = since.toISOString().slice(0, 10);

  const [{ data: dailyRows }, { count: activeEmployees }, { count: hotLeads }, { count: pendingFollowUps }, { data: openDeals }] =
    await Promise.all([
      supabase
        .from('analytics_daily')
        .select('*')
        .eq('tenant_id', session.tenantId)
        .eq('dimension', 'overall')
        .gte('day', sinceDay)
        .order('day'),
      supabase
        .from('ai_employees')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', session.tenantId)
        .eq('status', 'active')
        .is('deleted_at', null),
      supabase
        .from('leads')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', session.tenantId)
        .gte('intent_score', 70)
        .is('deleted_at', null),
      supabase
        .from('tasks')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', session.tenantId)
        .eq('status', 'open')
        .lte('due_at', new Date().toISOString()),
      supabase
        .from('deals')
        .select('value, stage')
        .eq('tenant_id', session.tenantId)
        .is('deleted_at', null)
        .not('stage', 'in', '(won,lost)'),
    ]);

  const rows = dailyRows ?? [];
  const sum = (key: keyof NonNullable<typeof dailyRows>[number]) =>
    rows.reduce((acc, r) => acc + (Number(r[key]) || 0), 0);

  const calls = sum('calls');
  const callsConnected = sum('calls_connected');
  const meetingsBooked = sum('meetings_booked');
  const dealsWon = sum('deals_won');
  const dealsWonValue = sum('deals_won_value');
  const dealsLost = sum('deals_lost');
  const conversationsTotal = sum('conversations_total');
  const conversationsGrounded = sum('conversations_grounded');

  const pipelineValue = (openDeals ?? []).reduce((acc, d) => acc + (d.value ?? 0), 0);
  const conversionRate = calls > 0 ? callsConnected / calls : 0;
  const closeRate = dealsWon + dealsLost > 0 ? dealsWon / (dealsWon + dealsLost) : 0;
  const groundingRate = conversationsTotal > 0 ? conversationsGrounded / conversationsTotal : 0;

  const hasAnyData = rows.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Analytics
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Last 30 days, across every channel and campaign.
        </p>
      </div>

      <nav aria-label="Analytics breakdowns" className="flex flex-wrap gap-4 text-[13px]">
        <Link href="/analytics/campaigns" className="text-[var(--signal-amber)] no-underline hover:underline">
          Campaign performance →
        </Link>
        <Link href="/analytics/products" className="text-[var(--signal-amber)] no-underline hover:underline">
          Product performance →
        </Link>
        <Link href="/analytics/employees" className="text-[var(--signal-amber)] no-underline hover:underline">
          AI employee performance →
        </Link>
        <Link href="/analytics/sources" className="text-[var(--signal-amber)] no-underline hover:underline">
          Lead source performance →
        </Link>
        <Link href="/insights" className="text-[var(--signal-amber)] no-underline hover:underline">
          AI insights →
        </Link>
      </nav>

      {!hasAnyData && (
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
          No rollup data yet — the nightly analytics job populates this once your first day of activity completes.
        </p>
      )}

      <section aria-label="Revenue and pipeline">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile label="Revenue closed" value={formatCurrency(dealsWonValue)} hint="Last 30 days" />
          <StatTile label="Pipeline value" value={formatCurrency(pipelineValue)} hint="Open deals" />
          <StatTile label="Sales closed" value={dealsWon} hint={`${dealsLost} lost`} />
          <StatTile
            label="Close rate"
            value={`${Math.round(closeRate * 100)}%`}
            hint="Of decided deals"
          />
        </div>
      </section>

      <section aria-label="Activity">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile label="Active AI employees" value={activeEmployees ?? 0} />
          <StatTile label="Calls" value={calls} hint={`${Math.round(conversionRate * 100)}% connected`} />
          <StatTile label="Meetings booked" value={meetingsBooked} />
          <StatTile
            label="Grounding rate"
            value={`${Math.round(groundingRate * 100)}%`}
            hint="AI turns backed by verified knowledge"
          />
        </div>
      </section>

      <section aria-label="Needs attention">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-2">
          <StatTile label="Hot leads" value={hotLeads ?? 0} hint="Intent score ≥ 70" />
          <StatTile label="Pending follow-ups" value={pendingFollowUps ?? 0} hint="Overdue tasks" />
        </div>
      </section>

      <Card>
        <CardHeader title="Not shown yet" />
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          ROI and CAC require cost data (ad spend, per-tenant billing) that ships with billing in a later phase —
          they are left out rather than shown as a misleading zero.
        </p>
      </Card>
    </div>
  );
}

function formatCurrency(value: number): string {
  return `₹${Math.round(value).toLocaleString('en-IN')}`;
}
