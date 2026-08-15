import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, CardHeader, Badge } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Lead' };

/**
 * Lead detail — unified timeline (screen 34).
 *
 * Channel is a filter on one timeline, never a separate tab — the brief's
 * "single unified customer timeline across all channels" is the entire point
 * of this screen. Calls and messages are fetched separately (different tables
 * by design, see architecture doc §4) then merged and sorted by time here,
 * which is the one place they need to look like the same thing.
 */
export default async function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: lead } = await supabase
    .from('leads')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!lead) notFound();

  const [{ data: memory }, { data: conversations }, { data: consents }] = await Promise.all([
    supabase.from('lead_memory').select('*').eq('lead_id', id).maybeSingle(),
    supabase
      .from('conversations')
      .select('id, channel, direction, status, started_at, ended_at, outcome, handoff_summary, sentiment_final')
      .eq('lead_id', id)
      .order('started_at', { ascending: false })
      .limit(50),
    supabase
      .from('consent_records')
      .select('channel, granted, captured_at')
      .eq('lead_id', id)
      .order('captured_at', { ascending: false }),
  ]);

  // Latest consent per channel — consent is append-only, so the newest row
  // per channel is the current state.
  const latestConsent = new Map<string, { granted: boolean; captured_at: string }>();
  for (const record of consents ?? []) {
    if (!latestConsent.has(record.channel)) {
      latestConsent.set(record.channel, record);
    }
  }

  return (
    <div className="grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-6">
        <div>
          <Link
            href="/leads"
            className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
          >
            ← Leads
          </Link>

          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[26px] font-semibold leading-[32px] text-[var(--text-primary)]">
              {lead.full_name ?? lead.phone_e164 ?? lead.email ?? 'Unnamed lead'}
            </h1>
            {lead.temperature === 'hot' && <Badge tone="coral">🔥 Hot</Badge>}
          </div>

          <p className="m-0 mt-1 font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-tertiary)]">
            {[lead.phone_e164, lead.email].filter(Boolean).join(' · ')}
            {lead.company ? ` · ${lead.company}` : ''}
          </p>

          <div
            className="mt-4 h-1.5 w-full rounded-full"
            style={{ background: 'var(--surface-2)' }}
          >
            <div
              className="h-full rounded-full"
              style={{
                width: `${lead.intent_score}%`,
                background:
                  lead.temperature === 'hot'
                    ? 'var(--ember-coral)'
                    : lead.temperature === 'warm'
                      ? 'var(--signal-amber)'
                      : 'var(--steel)',
              }}
            />
          </div>
          <p className="m-0 mt-1 text-[12px] text-[var(--text-tertiary)]">
            Intent {lead.intent_score}/100
          </p>
        </div>

        <Card padded={false}>
          <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
              Timeline
            </h2>
          </div>

          {!conversations || conversations.length === 0 ? (
            <p className="m-0 p-5 text-[14px] text-[var(--text-secondary)]">
              No conversations yet.
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {conversations.map((conv) => (
                <li
                  key={conv.id}
                  className="border-b px-5 py-4 last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span aria-hidden="true">{channelIcon(conv.channel)}</span>
                    <span className="font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                      {new Date(conv.started_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <StatusBadge status={conv.status} />
                    {conv.sentiment_final && (
                      <Badge tone="steel">{conv.sentiment_final}</Badge>
                    )}
                  </div>

                  {conv.outcome && (
                    <p className="m-0 mt-2 text-[14px] text-[var(--text-primary)]">
                      {conv.outcome}
                    </p>
                  )}
                  {conv.handoff_summary && (
                    <p className="m-0 mt-2 rounded-md border p-3 text-[13px] text-[var(--text-secondary)]"
                       style={{ background: 'var(--coral-tint)', borderColor: 'var(--coral-tint-border)' }}>
                      {conv.handoff_summary}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader title="AI memory" />
          {!memory ? (
            <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
              Nothing learned yet.
            </p>
          ) : (
            <dl className="m-0 flex flex-col gap-2 text-[13px]">
              {memory.budget && <MemoryRow label="Budget" value={memory.budget} />}
              {memory.decision_maker && (
                <MemoryRow label="Decision maker" value={memory.decision_maker} />
              )}
              {memory.timeline && <MemoryRow label="Timeline" value={memory.timeline} />}
              {Array.isArray(memory.pain_points) && memory.pain_points.length > 0 && (
                <MemoryRow label="Pain points" value={(memory.pain_points as string[]).join(', ')} />
              )}
              {Array.isArray(memory.competitors) && memory.competitors.length > 0 && (
                <MemoryRow label="Competitors" value={(memory.competitors as string[]).join(', ')} />
              )}
              {!memory.budget &&
                !memory.decision_maker &&
                !memory.timeline &&
                (!Array.isArray(memory.pain_points) || memory.pain_points.length === 0) && (
                  <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
                    Nothing learned yet.
                  </p>
                )}
            </dl>
          )}
        </Card>

        <Card>
          <CardHeader title="Consent" />
          <ul className="m-0 list-none p-0 text-[13px]">
            {(['whatsapp', 'email', 'voice', 'sms'] as const).map((channel) => {
              const consent = latestConsent.get(channel);
              return (
                <li
                  key={channel}
                  className="flex items-center justify-between border-b py-2 last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <span className="capitalize text-[var(--text-secondary)]">{channel}</span>
                  {consent ? (
                    <Badge tone={consent.granted ? 'teal' : 'coral'}>
                      {consent.granted ? '✓ Consented' : 'Withdrawn'}
                    </Badge>
                  ) : (
                    <Badge tone="steel">No record</Badge>
                  )}
                </li>
              );
            })}
          </ul>
          {lead.is_dnd && (
            <p className="m-0 mt-3 text-[12px] text-[var(--ember-coral)]">
              ⚠ On the Do Not Disturb registry
            </p>
          )}
        </Card>

        {lead.next_followup_at && (
          <Card>
            <CardHeader title="Next" />
            <p className="m-0 text-[13px] text-[var(--text-primary)]">
              Follow-up ·{' '}
              {new Date(lead.next_followup_at).toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
              })}
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

function MemoryRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </dt>
      <dd className="m-0 text-[var(--text-primary)]">{value}</dd>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === 'escalated' ? 'coral' : status === 'completed' ? 'teal' : 'amber';
  return <Badge tone={tone}>{status}</Badge>;
}

function channelIcon(channel: string): string {
  const icons: Record<string, string> = { voice: '📞', whatsapp: '💬', email: '✉', sms: '💬' };
  return icons[channel] ?? '•';
}
