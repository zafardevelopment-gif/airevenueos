import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, CardHeader, Badge } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { TakeoverPanel } from './takeover-panel';

export const metadata: Metadata = { title: 'Live transcript' };

/**
 * Live transcript & sentiment (screen 39) with the human takeover action
 * (screen 40) inline — the brief lists them as adjacent operations on the
 * same call, and splitting them into two screens would force a supervisor
 * watching a live transcript to navigate away at exactly the moment they
 * decide to intervene.
 *
 * Interrupted turns render distinctly, matching what the customer actually
 * heard rather than the full text the AI generated — the same principle the
 * design system states for the sandbox transcript view, now applied to a
 * real call.
 */
export default async function LiveCallDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: conversation } = await supabase
    .from('conversations')
    .select('*')
    .eq('id', id)
    .eq('tenant_id', session.tenantId)
    .maybeSingle();

  if (!conversation) notFound();

  const [{ data: turns }, { data: lead }, { data: employee }, { data: call }] = await Promise.all([
    supabase
      .from('conversation_turns')
      .select('*')
      .eq('conversation_id', id)
      .order('seq'),
    conversation.lead_id
      ? supabase.from('leads').select('full_name, phone_e164, intent_score, temperature').eq('id', conversation.lead_id).maybeSingle()
      : Promise.resolve({ data: null }),
    conversation.employee_id
      ? supabase.from('ai_employees').select('name').eq('id', conversation.employee_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('calls').select('*').eq('conversation_id', id).maybeSingle(),
  ]);

  const canTakeOver =
    session.role === 'owner' || session.role === 'admin' || session.role === 'agent';

  return (
    <div className="grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
      <div className="flex flex-col gap-4">
        <div>
          <Link
            href="/live"
            className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
          >
            ← Live calls
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[26px] font-semibold leading-[32px] text-[var(--text-primary)]">
              {lead?.full_name ?? lead?.phone_e164 ?? 'Unknown lead'}
            </h1>
            <StatusBadge status={conversation.status} />
          </div>
          <p className="m-0 mt-1 text-[13px] text-[var(--text-secondary)]">
            {employee?.name ?? 'AI Employee'}
            {call?.consent_disclosure_played && ' · Recording disclosure played'}
          </p>
        </div>

        <Card padded={false}>
          <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
              Transcript
            </h2>
          </div>

          {!turns || turns.length === 0 ? (
            <p className="m-0 p-5 text-[14px] text-[var(--text-secondary)]">
              No turns recorded yet.
            </p>
          ) : (
            <ul className="m-0 list-none p-0">
              {turns.map((turn) => (
                <li
                  key={turn.id}
                  className="border-b px-5 py-3 last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div
                    className="rounded-md px-3 py-2"
                    style={{
                      background: turn.role === 'ai' ? 'var(--surface-1)' : 'var(--surface-2)',
                      borderLeft:
                        turn.role === 'ai'
                          ? `2px solid ${turn.was_grounded === false ? 'var(--ember-coral)' : 'var(--signal-amber)'}`
                          : 'none',
                    }}
                  >
                    <p className="m-0 whitespace-pre-wrap font-[family-name:var(--font-plex-mono)] text-[13px] leading-[20px] text-[var(--text-primary)]">
                      {turn.content}
                      {turn.was_interrupted && (
                        <span className="ml-2 text-[11px] text-[var(--text-tertiary)]">
                          ⌁ interrupted
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {turn.sentiment && <Badge tone="steel">{turn.sentiment}</Badge>}
                    {turn.role === 'ai' && turn.was_grounded === false && (
                      <Badge tone="coral">⚠ unverified</Badge>
                    )}
                    {turn.detected_objection && (
                      <Badge tone="amber">{turn.detected_objection.replace('_', ' ')}</Badge>
                    )}
                    {typeof turn.latency_ms === 'object' &&
                      turn.latency_ms !== null &&
                      'total' in (turn.latency_ms as Record<string, unknown>) && (
                        <span className="tabular font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
                          {String((turn.latency_ms as Record<string, unknown>).total)}ms
                        </span>
                      )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        {lead && (
          <Card>
            <CardHeader title="Lead" />
            <p className="m-0 text-[13px] text-[var(--text-secondary)]">
              Intent {lead.intent_score}
              {lead.temperature === 'hot' && ' 🔥'}
            </p>
            {conversation.lead_id && (
              <Link
                href={`/leads/${conversation.lead_id}`}
                className="mt-2 inline-block text-[13px] text-[var(--signal-amber)] no-underline hover:underline"
              >
                View full profile →
              </Link>
            )}
          </Card>
        )}

        {conversation.handoff_summary && (
          <Card>
            <CardHeader title="Handoff summary" />
            <p className="m-0 text-[13px] leading-[19px] text-[var(--text-secondary)]">
              {conversation.handoff_summary}
            </p>
          </Card>
        )}

        <TakeoverPanel
          conversationId={conversation.id}
          status={conversation.status}
          canTakeOver={canTakeOver}
        />
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone = status === 'escalated' ? 'coral' : status === 'active' ? 'teal' : 'steel';
  return <Badge tone={tone}>{status}</Badge>;
}
