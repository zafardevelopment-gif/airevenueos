import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCapability } from '@/lib/auth';
import { NewLeadForm } from './new-lead-form';

export const metadata: Metadata = { title: 'Add a lead' };

export default async function NewLeadPage() {
  await requireCapability('leads.manage');

  return (
    <div className="flex max-w-lg flex-col gap-6">
      <div>
        <Link
          href="/leads"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Leads
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Add a lead
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Tell us how they agreed to be contacted — your AI checks this before
          reaching out on any channel.
        </p>
      </div>

      <NewLeadForm />
    </div>
  );
}
