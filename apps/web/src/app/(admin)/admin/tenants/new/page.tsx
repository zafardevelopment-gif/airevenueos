import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { OnboardOnBehalfForm } from './onboard-on-behalf-form';

export const metadata: Metadata = { title: 'Create workspace' };

/**
 * Onboarding-on-behalf-of-customer (screen 62).
 *
 * For a customer sold to directly (over a call, by an account manager) —
 * distinct from self-serve /signup and distinct from impersonation (which
 * requires the tenant to already exist). See
 * packages/db/src/admin-provisioning-client.ts for the provisioning path.
 */
export default async function NewTenantPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: plans } = await supabase
    .from('plans')
    .select('slug, name')
    .eq('is_active', true)
    .order('sort_order');

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div>
        <Link
          href="/admin/tenants"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Tenants
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Create workspace for a customer
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Sends the customer an email to set their own password. They land straight in onboarding once they do.
        </p>
      </div>

      <OnboardOnBehalfForm plans={plans ?? []} />
    </div>
  );
}
