import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardHeader, EmptyState } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Resellers' };

/**
 * Reseller/agency management (screen 69) — platform-admin oversight.
 *
 * A reseller is any tenant that is the `parent_tenant_id` of at least one
 * other tenant (migration 0003's one-level hierarchy). There is no separate
 * "is this tenant a reseller" flag — being a parent IS what makes it one.
 */
export default async function AdminResellersPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: subTenants } = await supabase
    .from('tenants')
    .select('id, name, parent_tenant_id')
    .not('parent_tenant_id', 'is', null)
    .is('deleted_at', null);

  const resellerIds = [...new Set((subTenants ?? []).map((t) => t.parent_tenant_id).filter((id): id is string => Boolean(id)))];

  const { data: resellers } =
    resellerIds.length > 0
      ? await supabase.from('tenants').select('id, name, slug').in('id', resellerIds)
      : { data: [] };

  const subCountByReseller = new Map<string, number>();
  for (const sub of subTenants ?? []) {
    if (!sub.parent_tenant_id) continue;
    subCountByReseller.set(sub.parent_tenant_id, (subCountByReseller.get(sub.parent_tenant_id) ?? 0) + 1);
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Resellers
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Agencies managing their own sub-tenant accounts under white-label branding.
        </p>
      </div>

      {(resellers ?? []).length === 0 ? (
        <EmptyState
          title="No resellers yet"
          description="A tenant becomes a reseller once it has at least one sub-tenant under it. Create one from a tenant's detail page."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {(resellers ?? []).map((reseller) => (
            <Link key={reseller.id} href={`/admin/resellers/${reseller.id}`} className="no-underline">
              <Card>
                <CardHeader title={reseller.name} />
                <p className="m-0 text-[13px] text-[var(--text-secondary)]">
                  {subCountByReseller.get(reseller.id) ?? 0} sub-tenant{(subCountByReseller.get(reseller.id) ?? 0) === 1 ? '' : 's'}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
