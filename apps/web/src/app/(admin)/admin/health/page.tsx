import type { Metadata } from 'next';
import { StatTile, Card, CardHeader, Badge, Alert, EmptyState } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'System health' };

/**
 * System health & logs (screen 67).
 *
 * HONEST GAP: no APM/error-tracking product (Sentry or similar) is wired up
 * anywhere in this codebase — every job and webhook route logs via plain
 * `console.*` (see docs/PHASE-9-SUMMARY.md). This screen shows what real
 * data already exists to reflect system health: the job queue's own
 * `pending`/`running`/`dead` counts, which are the closest thing to a health
 * signal available without adding external infrastructure.
 */
export default async function AdminHealthPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const since24h = new Date(Date.now() - 24 * 3_600_000).toISOString();

  const [{ count: pending }, { count: running }, { count: dead }, { count: failedRecent }, { data: deadJobs }] =
    await Promise.all([
      supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'running'),
      supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'dead'),
      supabase
        .from('jobs')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'failed')
        .gte('created_at', since24h),
      supabase
        .from('jobs')
        .select('id, kind, tenant_id, last_error, created_at')
        .eq('status', 'dead')
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          System health
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Job queue health — the closest signal available without external observability tooling.</p>
      </div>

      <Alert tone="steel" title="No error tracking or APM is wired up yet">
        Every worker job and webhook route logs via plain console output today, not a structured logger or a
        service like Sentry. This screen reflects real job-queue state; it is not a substitute for real
        observability infrastructure.
      </Alert>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Pending jobs" value={pending ?? 0} />
        <StatTile label="Running jobs" value={running ?? 0} />
        <StatTile label="Dead jobs" value={dead ?? 0} hint="Exhausted retries" />
        <StatTile label="Failed (24h)" value={failedRecent ?? 0} hint="Will retry" />
      </div>

      <Card>
        <CardHeader title="Dead-lettered jobs" />
        {(deadJobs ?? []).length === 0 ? (
          <EmptyState title="No dead jobs" description="Jobs that exhaust their retries will show up here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Dead-lettered jobs</caption>
              <thead>
                <tr>
                  <Th>Kind</Th>
                  <Th>Error</Th>
                  <Th>When</Th>
                </tr>
              </thead>
              <tbody>
                {(deadJobs ?? []).map((job) => (
                  <tr key={job.id} className="border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                    <td className="px-3 py-2.5">
                      <Badge tone="coral">{job.kind}</Badge>
                    </td>
                    <td className="max-w-md truncate px-3 py-2.5 text-[var(--text-secondary)]">{job.last_error ?? '—'}</td>
                    <td className="px-3 py-2.5 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                      {new Date(job.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th scope="col" className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
      {children}
    </th>
  );
}
