import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { SUPPORTED_LANGUAGES } from '@arvo/config';
import { NewEmployeeForm } from './new-employee-form';

export const metadata: Metadata = { title: 'New AI Employee' };

export default async function NewEmployeePage() {
  const session = await requireCapability('employees.manage');
  const supabase = await supabaseServer();

  const { data: products } = await supabase
    .from('products')
    .select('id, name')
    .eq('tenant_id', session.tenantId)
    .is('deleted_at', null)
    .order('created_at');

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div>
        <Link
          href="/employees"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← AI Employees
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          New AI employee
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          We&apos;ll write a first script from your knowledge base — review and
          edit it before it goes live.
        </p>
      </div>

      <NewEmployeeForm products={products ?? []} languages={SUPPORTED_LANGUAGES} />
    </div>
  );
}
