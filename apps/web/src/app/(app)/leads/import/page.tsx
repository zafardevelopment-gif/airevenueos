import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCapability } from '@/lib/auth';
import { ImportWizard } from './import-wizard';

export const metadata: Metadata = { title: 'Import leads' };

/**
 * Import wizard (screen 35).
 *
 * CSV parsing and field mapping happen entirely client-side — the file never
 * leaves the browser until the user has mapped columns and resolved
 * duplicates, so a large or malformed file fails fast in the UI rather than
 * after an upload round-trip.
 */
export default async function ImportLeadsPage() {
  await requireCapability('leads.manage');

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <Link
          href="/leads"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Leads
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Import leads
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Upload a CSV, match your columns, and review duplicates before anything
          is added.
        </p>
      </div>

      <ImportWizard />
    </div>
  );
}
