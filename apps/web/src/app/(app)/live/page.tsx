import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Live calls' };

/**
 * Live calling console (screen 38) with the escalation queue that opens into
 * the human takeover flow (screen 40).
 *
 * This page renders from a snapshot query — Phase 4 wires the schema and
 * media plane that produce active calls, but the Realtime subscription that
 * would make this genuinely live (updating as calls connect/end without a
 * refresh) is a UI-layer addition once real call volume exists to watch. The
 * query itself is correct and will show real active calls the moment the
 * media plane starts creating them; only the "live" auto-refresh is deferred.
 */
export default async function LiveCallsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const [{ data: activeConversations }, { data: escalated }] = await Promise.all([
    supabase
      .from('conversations')
      .select('id, lead_id, employee_id, channel, started_at, status')
      .eq('tenant_id', session.tenantId)
      .eq('channel', 'voice')
      .eq('status', 'active')
      .order('started_at', { ascending: false }),
    supabase
      .from('conversations')
      .select('id, lead_id, employee_id, channel, started_at, handoff_summary')
      .eq('tenant_id', session.tenantId)
      .eq('status', 'escalated')
      .order('started_at', { ascending: false })
      .limit(20),
  ]);

  const leadIds = [
    ...new Set(
      [...(activeConversations ?? []), ...(escalated ?? [])]
        .map((c) => c.lead_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const employeeIds = [
    ...new Set(
      [...(activeConversations ?? []), ...(escalated ?? [])]
        .map((c) => c.employee_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [{ data: leads }, { data: employees }] = await Promise.all([
    leadIds.length > 0
      ? supabase.from('leads').select('id, full_name, phone_e164, intent_score, temperature').in('id', leadIds)
      : Promise.resolve({ data: [] }),
    employeeIds.length > 0
      ? supabase.from('ai_employees').select('id, name').in('id', employeeIds)
      : Promise.resolve({ data: [] }),
  ]);

  const leadsById = new Map((leads ?? []).map((l) => [l.id, l]));
  const employeesById = new Map((employees ?? []).map((e) => [e.id, e]));

  const active = activeConversations ?? [];
  const queue = escalated ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Live calls
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          {active.length} active · {queue.length} waiting for a human
        </p>
      </div>

      {active.length === 0 ? (
        <EmptyState
          title="No calls in progress"
          description="Voice calls in progress will appear here, with a live transcript and the option to listen in or take over."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {active.map((conv) => {
            const lead = conv.lead_id ? leadsById.get(conv.lead_id) : undefined;
            const employee = conv.employee_id ? employeesById.get(conv.employee_id) : undefined;

            return (
              <Link key={conv.id} href={`/live/${conv.id}`} className="no-underline">
                <Card>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-[family-name:var(--font-space-grotesk)] text-[15px] font-semibold text-[var(--text-primary)]">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full"
                        style={{ background: 'var(--circuit-teal)' }}
                      />
                      {employee?.name ?? 'AI Employee'}
                    </span>
                    <Badge tone="teal">On call</Badge>
                  </div>
                  <p className="m-0 mt-2 font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-secondary)]">
                    {lead?.full_name ?? lead?.phone_e164 ?? 'Unknown lead'}
                  </p>
                  {lead && (
                    <p className="tabular m-0 mt-1 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                      Intent {lead.intent_score}
                      {lead.temperature === 'hot' ? ' 🔥' : ''}
                    </p>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <div>
        <h2 className="m-0 mb-3 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
          Needs a human ({queue.length})
        </h2>

        {queue.length === 0 ? (
          <p className="m-0 text-[14px] text-[var(--text-secondary)]">
            Nothing waiting right now.
          </p>
        ) : (
          <Card padded={false}>
            <ul className="m-0 list-none p-0">
              {queue.map((conv) => {
                const lead = conv.lead_id ? leadsById.get(conv.lead_id) : undefined;
                return (
                  <li
                    key={conv.id}
                    className="flex flex-wrap items-center gap-3 border-b p-4 last:border-0"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <Badge tone="coral">Escalated</Badge>
                    <span className="text-[14px] text-[var(--text-primary)]">
                      {lead?.full_name ?? lead?.phone_e164 ?? 'Unknown lead'}
                    </span>
                    {conv.handoff_summary && (
                      <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-secondary)]">
                        {conv.handoff_summary}
                      </span>
                    )}
                    <Link
                      href={`/live/${conv.id}`}
                      className="ml-auto text-[13px] text-[var(--signal-amber)] no-underline hover:underline"
                    >
                      Take over →
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
