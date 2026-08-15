import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { AbTestForm } from './ab-test-form';

export const metadata: Metadata = { title: 'New A/B test' };

export default async function NewAbTestPage() {
  const session = await requireCapability('ab_tests.manage');
  const supabase = await supabaseServer();

  const [{ data: employees }, { data: campaigns }] = await Promise.all([
    supabase
      .from('ai_employees')
      .select('id, name')
      .eq('tenant_id', session.tenantId)
      .eq('status', 'active')
      .is('deleted_at', null),
    supabase
      .from('campaigns')
      .select('id, name')
      .eq('tenant_id', session.tenantId),
  ]);

  const employeeIds = (employees ?? []).map((e) => e.id);
  const { data: promptVersions } =
    employeeIds.length > 0
      ? await supabase
          .from('prompt_versions')
          .select('id, employee_id, version, change_note')
          .in('employee_id', employeeIds)
          .order('version', { ascending: false })
      : { data: [] };

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <Link
          href="/ab-tests"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← A/B tests
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          New A/B test
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Pick an employee and two prompt versions to compare. Conversations for this employee will be split
          between them automatically once the test starts.
        </p>
      </div>

      <AbTestForm
        employees={employees ?? []}
        campaigns={campaigns ?? []}
        promptVersions={promptVersions ?? []}
      />
    </div>
  );
}
