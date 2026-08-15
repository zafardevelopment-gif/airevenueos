import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, CardHeader, Badge, StatusDot } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { ScriptEditor } from './script-editor';

export const metadata: Metadata = { title: 'AI Employee' };

/**
 * Employee detail / profile (screen 20) with the script editor and version
 * history (screen 22) as its main tab.
 *
 * The active version is highlighted distinctly from drafts so it is always
 * obvious which text is actually live — the brief's versioning requirement
 * only has value if a reviewer can immediately tell live from proposed.
 */
export default async function EmployeeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: employee } = await supabase
    .from('ai_employees')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!employee) notFound();

  const [{ data: versions }, { data: assignedProducts }] = await Promise.all([
    supabase
      .from('prompt_versions')
      .select('id, version, system_prompt, greeting, change_note, authored_by, approved_at, created_at')
      .eq('employee_id', id)
      .order('version', { ascending: false }),
    supabase
      .from('employee_products')
      .select('products(id, name)')
      .eq('employee_id', id),
  ]);

  const canEdit =
    session.role === 'owner' || session.role === 'admin' || session.role === 'manager';

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <Link
          href="/employees"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← AI Employees
        </Link>

        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            {employee.name}
          </h1>
          <StatusDot status={employee.status === 'active' ? 'idle' : 'paused'} />
        </div>

        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          {[employee.department, employee.languages.join('/').toUpperCase()]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardHeader title="Channels" />
          <div className="flex flex-wrap gap-2">
            {employee.channels.map((channel) => (
              <Badge key={channel} tone="steel">
                {channel}
              </Badge>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader title="Products" />
          {assignedProducts && assignedProducts.length > 0 ? (
            <ul className="m-0 list-none p-0 text-[13px]">
              {assignedProducts.map((entry, i) => {
                const product = entry.products as unknown as { id: string; name: string } | null;
                return (
                  <li key={product?.id ?? i} className="text-[var(--text-secondary)]">
                    {product?.name}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
              No products assigned yet.
            </p>
          )}
        </Card>

        <Card>
          <CardHeader title="Personality" />
          <p className="m-0 text-[13px] capitalize text-[var(--text-secondary)]">
            {(employee.personality as { tone?: string })?.tone ?? 'Not set'}
          </p>
        </Card>
      </div>

      <ScriptEditor
        employeeId={employee.id}
        activeVersionId={employee.active_prompt_version_id}
        versions={versions ?? []}
        canEdit={canEdit}
      />
    </div>
  );
}
