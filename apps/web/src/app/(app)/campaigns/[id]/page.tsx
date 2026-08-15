import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, CardHeader, Badge, Alert } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { CampaignControls } from './campaign-controls';

export const metadata: Metadata = { title: 'Campaign' };

/**
 * Campaign live monitor (screen 32).
 *
 * Shows the working set's state distribution and per-lead skip reasons —
 * the answer to "why didn't my campaign call this lead" (architecture doc
 * §4) lives directly on `campaign_leads.skip_reason`, surfaced here rather
 * than requiring a support ticket to trace through logs.
 */
export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: campaign } = await supabase
    .from('campaigns')
    .select('*')
    .eq('id', id)
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .maybeSingle();

  if (!campaign) notFound();

  const [{ data: employee }, { data: campaignLeads }] = await Promise.all([
    campaign.employee_id
      ? supabase.from('ai_employees').select('name').eq('id', campaign.employee_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from('campaign_leads')
      .select('lead_id, state, attempt_count, skip_reason, next_attempt_at')
      .eq('campaign_id', id),
  ]);

  const leads = campaignLeads ?? [];
  const counts = {
    pending: leads.filter((l) => l.state === 'pending').length,
    in_progress: leads.filter((l) => l.state === 'in_progress').length,
    done: leads.filter((l) => l.state === 'done').length,
    failed: leads.filter((l) => l.state === 'failed').length,
    skipped: leads.filter((l) => l.state === 'skipped').length,
  };

  const canManage =
    session.role === 'owner' || session.role === 'admin' || session.role === 'manager';

  const schedule = campaign.schedule as {
    days?: string[];
    startTime?: string;
    endTime?: string;
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <Link
          href="/campaigns"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Campaigns
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[26px] font-semibold leading-[32px] text-[var(--text-primary)]">
            {campaign.name}
          </h1>
          <StatusBadge status={campaign.status} />
        </div>
        <p className="m-0 mt-1 text-[13px] text-[var(--text-secondary)]">
          {employee?.name ?? 'No employee assigned'} · {campaign.channel}
        </p>
      </div>

      {campaign.is_sandbox && (
        <Alert tone="amber" title="Testing mode">
          This campaign will simulate sends until its channel goes live in
          Compliance.
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Pending" value={counts.pending} />
        <Stat label="In progress" value={counts.in_progress} tone="amber" />
        <Stat label="Done" value={counts.done} tone="teal" />
        <Stat label="Failed" value={counts.failed} tone="coral" />
        <Stat label="Skipped" value={counts.skipped} tone="steel" />
      </div>

      <Card>
        <CardHeader title="Schedule" />
        <p className="m-0 text-[13px] text-[var(--text-secondary)]">
          {(schedule.days ?? []).join(', ') || 'No days set'} · {schedule.startTime ?? '—'}–
          {schedule.endTime ?? '—'}
          {campaign.daily_limit && ` · up to ${campaign.daily_limit}/day`}
        </p>
      </Card>

      <CampaignControls
        campaignId={campaign.id}
        status={campaign.status}
        canManage={canManage}
      />

      {leads.filter((l) => l.state === 'failed' || l.state === 'skipped').length > 0 && (
        <Card padded={false}>
          <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
              Not reached
            </h2>
          </div>
          <ul className="m-0 list-none p-0">
            {leads
              .filter((l) => l.state === 'failed' || l.state === 'skipped')
              .slice(0, 30)
              .map((l) => (
                <li
                  key={l.lead_id}
                  className="flex flex-wrap items-center gap-2 border-b px-5 py-2.5 text-[13px] last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <Link
                    href={`/leads/${l.lead_id}`}
                    className="font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--signal-amber)] no-underline hover:underline"
                  >
                    View lead
                  </Link>
                  <span className="text-[var(--text-secondary)]">
                    {l.skip_reason ?? 'No reason recorded'}
                  </span>
                </li>
              ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === 'running' ? 'teal' : status === 'stopped' ? 'coral' : status === 'paused' ? 'amber' : 'steel';
  return <Badge tone={tone}>{status}</Badge>;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'amber' | 'teal' | 'coral' | 'steel' }) {
  return (
    <Card>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </p>
      <p
        className="tabular m-0 mt-1 font-[family-name:var(--font-space-grotesk)] text-[22px] font-semibold"
        style={{ color: tone ? `var(--${tone === 'teal' ? 'circuit-teal' : tone === 'coral' ? 'ember-coral' : tone === 'amber' ? 'signal-amber' : 'steel'})` : 'var(--text-primary)' }}
      >
        {value}
      </p>
    </Card>
  );
}
