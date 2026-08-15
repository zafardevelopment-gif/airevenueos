import type { Metadata } from 'next';
import Link from 'next/link';
import { ShiftBoard, Button, type ShiftBoardEmployee } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'AI Employees' };

/**
 * Employee roster (screen 19).
 *
 * The Shift Board is the page rather than a widget on it. Live status (on
 * call, messaging) still shows as idle here — that needs the conversation
 * engine actively tracking real-time state per employee, which is a Phase 4/6
 * concern (live calling console, campaign engine). Showing a fabricated
 * "on call" badge would make the product's signature element a lie.
 */
export default async function EmployeesPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: rows } = await supabase
    .from('ai_employees')
    .select('id, name, department, languages, status')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('created_at');

  const employees: ShiftBoardEmployee[] = (rows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status === 'active' ? 'idle' : 'paused',
    ...(row.department && { department: row.department }),
    languages: row.languages,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            AI Employees
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            Your digital sales team and what each one is working on.
          </p>
        </div>
        {employees.length > 0 && (
          <Link href="/employees/new" className="no-underline">
            <Button variant="primary">New employee</Button>
          </Link>
        )}
      </div>

      <ShiftBoard
        employees={employees}
        linkTo={(id) => `/employees/${id}`}
        emptyAction={
          <Link href="/employees/new" className="no-underline">
            <Button variant="primary">Create your first employee</Button>
          </Link>
        }
      />
    </div>
  );
}
