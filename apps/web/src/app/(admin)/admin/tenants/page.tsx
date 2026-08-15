import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Button, EmptyState } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Tenants' };

/**
 * Tenant list (screen 60).
 *
 * Cross-tenant read works here because `tenants_select` grants platform admins
 * a explicit additive policy — not because this page uses a service-role
 * client. Keeping admin reads inside RLS means an admin whose flag is revoked
 * immediately loses access with no code change.
 */
export default async function TenantsPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: tenants } = await supabase
    .from('tenants')
    .select('id, name, slug, status, industry, country, created_at, onboarded_at')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(100);

  const rows = tenants ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Tenants
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            {rows.length === 0
              ? 'No workspaces yet.'
              : `${rows.length} workspace${rows.length === 1 ? '' : 's'} on the platform.`}
          </p>
        </div>
        <Link href="/admin/tenants/new" className="no-underline">
          <Button variant="primary">Create workspace</Button>
        </Link>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No workspaces yet"
          description="Workspaces appear here as customers sign up."
        />
      ) : (
        <div
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <table className="w-full border-collapse text-[13px]">
            <caption className="sr-only">All workspaces on the platform</caption>
            <thead>
              <tr style={{ background: 'var(--surface-2)' }}>
                <Th>Workspace</Th>
                <Th>Status</Th>
                <Th>Industry</Th>
                <Th>Setup</Th>
                <Th>Created</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((tenant) => (
                <tr
                  key={tenant.id}
                  className="border-t"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/tenants/${tenant.id}`}
                      className="font-medium text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]"
                    >
                      {tenant.name}
                    </Link>
                    <p className="m-0 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                      {tenant.slug}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={tenant.status} />
                  </td>
                  <td className="px-4 py-3 text-[var(--text-secondary)]">
                    {tenant.industry}
                  </td>
                  <td className="px-4 py-3 text-[var(--text-secondary)]">
                    {tenant.onboarded_at ? 'Complete' : 'In progress'}
                  </td>
                  <td className="px-4 py-3 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                    {new Date(tenant.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th
      scope="col"
      className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]"
    >
      {children}
    </th>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === 'active'
      ? 'teal'
      : status === 'suspended' || status === 'cancelled'
        ? 'coral'
        : 'amber';
  return <Badge tone={tone}>{status}</Badge>;
}
