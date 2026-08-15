import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState, Button } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Leads' };

/**
 * Lead list (screen 33).
 *
 * Sorted by intent score by default — the brief's buying-intent engine exists
 * so a human glancing at this table sees who is closest to buying first,
 * without having to read every row.
 *
 * Full import wizard (CSV/Excel/API field mapping, screen 35) is Phase 6 per
 * the roadmap; a minimal single-lead form covers Phase 3's need to have
 * someone to converse with.
 */
export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const session = await requireSession();
  const { status } = await searchParams;
  const supabase = await supabaseServer();

  let query = supabase
    .from('leads')
    .select('id, full_name, phone_e164, email, company, status, intent_score, temperature, next_followup_at')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('intent_score', { ascending: false })
    .limit(200);

  if (status) query = query.eq('status', status as never);

  const { data: leads } = await query;
  const list = leads ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Leads
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            Sorted by how close they are to buying.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/leads/import" className="no-underline">
            <Button variant="secondary">Import</Button>
          </Link>
          <Link href="/leads/new" className="no-underline">
            <Button variant="primary">Add a lead</Button>
          </Link>
        </div>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title="No leads yet"
          description="Add one manually, or import a list once bulk import lands. Your AI employees need leads to talk to."
          action={
            <Link href="/leads/new" className="no-underline">
              <Button variant="primary">Add your first lead</Button>
            </Link>
          }
        />
      ) : (
        <Card padded={false}>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Leads, sorted by intent score</caption>
              <thead>
                <tr style={{ background: 'var(--surface-2)' }}>
                  <Th>Name</Th>
                  <Th>Company</Th>
                  <Th>Status</Th>
                  <Th align="right">Intent</Th>
                  <Th>Follow-up</Th>
                </tr>
              </thead>
              <tbody>
                {list.map((lead) => (
                  <tr
                    key={lead.id}
                    className="border-t"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-medium text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]"
                      >
                        {lead.full_name ?? lead.phone_e164 ?? lead.email ?? 'Unnamed lead'}
                      </Link>
                      <p className="m-0 mt-0.5 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                        {lead.phone_e164 ?? lead.email ?? '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-[var(--text-secondary)]">
                      {lead.company ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="steel">{lead.status.replace('_', ' ')}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <IntentBadge score={lead.intent_score} temperature={lead.temperature} />
                    </td>
                    <td className="px-4 py-3 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                      {lead.next_followup_at
                        ? new Date(lead.next_followup_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                          })
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function Th({ children, align }: { children: React.ReactNode; align?: 'right' }) {
  return (
    <th
      scope="col"
      className={`px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)] ${align === 'right' ? 'text-right' : 'text-left'}`}
    >
      {children}
    </th>
  );
}

function IntentBadge({ score, temperature }: { score: number; temperature: string }) {
  const tone = temperature === 'hot' ? 'coral' : temperature === 'warm' ? 'amber' : 'steel';
  return (
    <span className="inline-flex items-center gap-1.5">
      {temperature === 'hot' && <span aria-hidden="true">🔥</span>}
      <span className="tabular font-[family-name:var(--font-plex-mono)]">{score}</span>
      <Badge tone={tone}>{temperature}</Badge>
    </span>
  );
}
