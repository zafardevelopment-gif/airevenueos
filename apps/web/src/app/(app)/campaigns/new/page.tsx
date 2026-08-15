import type { Metadata } from 'next';
import Link from 'next/link';
import { requireCapability, supabaseServer } from '@/lib/auth';
import { CampaignForm } from './campaign-form';

export const metadata: Metadata = { title: 'New campaign' };

/**
 * Campaign builder (screen 31).
 */
export default async function NewCampaignPage() {
  const session = await requireCapability('campaigns.manage');
  const supabase = await supabaseServer();

  const [{ data: employees }, { data: products }] = await Promise.all([
    supabase
      .from('ai_employees')
      .select('id, name, channels')
      .eq('tenant_id', session.tenantId)
      .eq('status', 'active')
      .is('deleted_at', null),
    supabase
      .from('products')
      .select('id, name')
      .eq('tenant_id', session.tenantId)
      .is('deleted_at', null),
  ]);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <Link
          href="/campaigns"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← Campaigns
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          New campaign
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Starts in testing mode — nobody real is contacted until you take it
          live from the campaign page.
        </p>
      </div>

      <CampaignForm employees={employees ?? []} products={products ?? []} />
    </div>
  );
}
