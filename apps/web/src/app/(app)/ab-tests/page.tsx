import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, Button, EmptyState } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'A/B tests' };

/**
 * A/B test setup & results — list view (screen 23).
 *
 * Deliberately two variants and one metric per test (see migration 0016
 * comment on prompt_ab_tests) — enough for a pilot tenant's traffic to
 * produce a usable answer, not a general experimentation platform.
 */
export default async function AbTestsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: tests } = await supabase
    .from('prompt_ab_tests')
    .select('id, name, status, winner, started_at, ended_at, employee_id')
    .eq('tenant_id', session.tenantId)
    .order('started_at', { ascending: false });

  const employeeIds = [...new Set((tests ?? []).map((t) => t.employee_id))];
  const { data: employees } =
    employeeIds.length > 0
      ? await supabase.from('ai_employees').select('id, name').in('id', employeeIds)
      : { data: [] };
  const nameByEmployee = new Map((employees ?? []).map((e) => [e.id, e.name]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            A/B tests
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            Compare two prompt versions across live traffic.
          </p>
        </div>
        <Link href="/ab-tests/new" className="no-underline">
          <Button variant="primary">New test</Button>
        </Link>
      </div>

      {(tests ?? []).length === 0 ? (
        <EmptyState
          title="No tests yet"
          description="Run two prompt variants against each other and see which one converts better."
          action={
            <Link href="/ab-tests/new" className="no-underline">
              <Button variant="primary">Create your first test</Button>
            </Link>
          }
        />
      ) : (
        <div className="flex flex-col gap-3">
          {(tests ?? []).map((test) => (
            <Link key={test.id} href={`/ab-tests/${test.id}`} className="no-underline">
              <Card>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="m-0 text-[15px] font-semibold text-[var(--text-primary)]">{test.name}</p>
                    <p className="m-0 mt-0.5 text-[12px] text-[var(--text-tertiary)]">
                      {nameByEmployee.get(test.employee_id) ?? 'Unknown employee'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {test.status === 'running' && <Badge tone="teal">Running</Badge>}
                    {test.status === 'completed' && (
                      <Badge tone={test.winner === 'inconclusive' ? 'steel' : 'amber'}>
                        {test.winner === 'inconclusive' ? 'Inconclusive' : `Variant ${test.winner?.toUpperCase()} won`}
                      </Badge>
                    )}
                    {test.status === 'stopped' && <Badge tone="steel">Stopped</Badge>}
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
