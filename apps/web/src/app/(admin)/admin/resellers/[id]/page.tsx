import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Card, CardHeader, Badge, EmptyState } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { MarkupForm } from './markup-form';

export const metadata: Metadata = { title: 'Reseller detail' };

/**
 * Reseller detail — platform-admin view of one reseller's sub-tenants and
 * billing markup, combining brief screens 71 ("Sub-tenant list & creation")
 * and 72 ("Sub-tenant billing/markup configuration") into one page since a
 * platform admin manages both together for a given reseller.
 */
export default async function AdminResellerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: reseller } = await supabase
    .from('tenants')
    .select('id, name, slug')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!reseller) notFound();

  const [{ data: subTenants }, { data: markup }] = await Promise.all([
    supabase.from('tenants').select('id, name, status, created_at').eq('parent_tenant_id', id).is('deleted_at', null),
    supabase.from('reseller_configs').select('markup_type, markup_value, brand_name, support_email').eq('tenant_id', id).maybeSingle(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/resellers" className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]">
          ← Resellers
        </Link>
        <h1 className="m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          {reseller.name}
        </h1>
      </div>

      <Card>
        <CardHeader title="Billing markup" />
        <MarkupForm tenantId={reseller.id} markup={markup ?? null} />
      </Card>

      <Card>
        <CardHeader title={`Sub-tenants (${(subTenants ?? []).length})`} />
        {(subTenants ?? []).length === 0 ? (
          <EmptyState title="No sub-tenants yet" description="Sub-tenants created under this reseller will appear here." />
        ) : (
          <ul className="m-0 list-none p-0">
            {(subTenants ?? []).map((sub) => (
              <li key={sub.id} className="flex items-center justify-between gap-4 border-b py-3 last:border-0" style={{ borderColor: 'var(--border-hairline)' }}>
                <Link href={`/admin/tenants/${sub.id}`} className="text-[14px] text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]">
                  {sub.name}
                </Link>
                <Badge tone={sub.status === 'active' ? 'teal' : sub.status === 'suspended' ? 'coral' : 'amber'}>{sub.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
