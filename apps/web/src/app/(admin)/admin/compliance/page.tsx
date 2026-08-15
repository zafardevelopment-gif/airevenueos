import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Compliance oversight' };

/**
 * Cross-tenant compliance oversight (screen 70).
 *
 * What platform support looks at when a customer calls in with "why isn't my
 * WhatsApp working" or when auditing overall platform health: DLT status,
 * template approval rates, and DND/consent posture, across every tenant at
 * once. Reads work through the ordinary RLS platform-admin policy (the same
 * additive grant every Phase 2 table already carries) rather than a
 * service-role bypass — an admin whose flag is revoked loses this view
 * immediately, with no separate code path to also lock down.
 */
export default async function AdminCompliancePage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const [{ data: tenants }, { data: channels }, { data: templates }, { data: dlt }, { data: dataRequests }] =
    await Promise.all([
      supabase.from('tenants').select('id, name, country').is('deleted_at', null),
      supabase.from('channels').select('tenant_id, kind, state'),
      supabase.from('message_templates').select('tenant_id, status'),
      supabase.from('dlt_registrations').select('tenant_id, status'),
      supabase
        .from('data_requests')
        .select('tenant_id, kind, status, created_at')
        .in('status', ['pending', 'processing'])
        .order('created_at', { ascending: true })
        .limit(50),
    ]);

  const tenantsById = new Map((tenants ?? []).map((t) => [t.id, t]));

  const channelsByTenant = new Map<string, { kind: string; state: string }[]>();
  for (const channel of channels ?? []) {
    const list = channelsByTenant.get(channel.tenant_id) ?? [];
    list.push({ kind: channel.kind, state: channel.state });
    channelsByTenant.set(channel.tenant_id, list);
  }

  const dltByTenant = new Map((dlt ?? []).map((d) => [d.tenant_id, d.status]));

  const templateStatsByTenant = new Map<string, { approved: number; rejected: number; pending: number }>();
  for (const template of templates ?? []) {
    const stats = templateStatsByTenant.get(template.tenant_id) ?? {
      approved: 0,
      rejected: 0,
      pending: 0,
    };
    if (template.status === 'approved') stats.approved++;
    else if (template.status === 'rejected') stats.rejected++;
    else stats.pending++;
    templateStatsByTenant.set(template.tenant_id, stats);
  }

  const flaggedTenants = [...tenantsById.values()].filter((tenant) => {
    const tenantChannels = channelsByTenant.get(tenant.id) ?? [];
    const hasRejected = tenantChannels.some((c) => c.state === 'rejected');
    const dltRejected = dltByTenant.get(tenant.id) === 'rejected';
    const templateStats = templateStatsByTenant.get(tenant.id);
    return hasRejected || dltRejected || (templateStats?.rejected ?? 0) > 0;
  });

  const pendingRequests = dataRequests ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Compliance oversight
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Every tenant&apos;s channel, DLT and template status in one place.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
            Tenants needing attention
          </p>
          <p className="tabular m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold text-[var(--text-primary)]">
            {flaggedTenants.length}
          </p>
        </Card>
        <Card>
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
            Pending data requests
          </p>
          <p className="tabular m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold text-[var(--text-primary)]">
            {pendingRequests.length}
          </p>
        </Card>
        <Card>
          <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
            Tenants live on at least one channel
          </p>
          <p className="tabular m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold text-[var(--text-primary)]">
            {
              [...channelsByTenant.values()].filter((list) => list.some((c) => c.state === 'live'))
                .length
            }
          </p>
        </Card>
      </div>

      {flaggedTenants.length > 0 && (
        <Card padded={false}>
          <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
              Needs attention
            </h2>
          </div>
          <ul className="m-0 list-none p-0">
            {flaggedTenants.map((tenant) => {
              const tenantChannels = channelsByTenant.get(tenant.id) ?? [];
              const dltStatus = dltByTenant.get(tenant.id);
              const templateStats = templateStatsByTenant.get(tenant.id);

              return (
                <li
                  key={tenant.id}
                  className="flex flex-wrap items-center gap-3 border-b px-5 py-3 last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <Link
                    href={`/admin/tenants/${tenant.id}`}
                    className="text-[14px] font-medium text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]"
                  >
                    {tenant.name}
                  </Link>
                  {tenantChannels
                    .filter((c) => c.state === 'rejected')
                    .map((c) => (
                      <Badge key={c.kind} tone="coral">
                        {c.kind} rejected
                      </Badge>
                    ))}
                  {dltStatus === 'rejected' && <Badge tone="coral">DLT rejected</Badge>}
                  {templateStats && templateStats.rejected > 0 && (
                    <Badge tone="coral">{templateStats.rejected} template(s) rejected</Badge>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card padded={false}>
        <div className="border-b px-5 py-4" style={{ borderColor: 'var(--border-hairline)' }}>
          <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[17px] font-semibold text-[var(--text-primary)]">
            All tenants
          </h2>
        </div>

        {tenantsById.size === 0 ? (
          <div className="p-5">
            <EmptyState title="No tenants yet" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Compliance status per tenant</caption>
              <thead>
                <tr style={{ background: 'var(--surface-2)' }}>
                  <Th>Tenant</Th>
                  <Th>Country</Th>
                  <Th>DLT</Th>
                  <Th>Templates</Th>
                  <Th>Channels</Th>
                </tr>
              </thead>
              <tbody>
                {[...tenantsById.values()].map((tenant) => {
                  const tenantChannels = channelsByTenant.get(tenant.id) ?? [];
                  const dltStatus = dltByTenant.get(tenant.id);
                  const templateStats = templateStatsByTenant.get(tenant.id);

                  return (
                    <tr
                      key={tenant.id}
                      className="border-t"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/tenants/${tenant.id}`}
                          className="text-[var(--text-primary)] no-underline hover:text-[var(--signal-amber)]"
                        >
                          {tenant.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">{tenant.country}</td>
                      <td className="px-4 py-3">
                        {dltStatus ? (
                          <Badge tone={dltStatus === 'approved' ? 'teal' : dltStatus === 'rejected' ? 'coral' : 'amber'}>
                            {dltStatus}
                          </Badge>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {templateStats
                          ? `${templateStats.approved} approved, ${templateStats.pending} pending`
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {tenantChannels.map((c, i) => (
                            <Badge
                              key={`${c.kind}-${i}`}
                              tone={c.state === 'live' ? 'teal' : c.state === 'rejected' ? 'coral' : 'steel'}
                            >
                              {c.kind}
                            </Badge>
                          ))}
                          {tenantChannels.length === 0 && (
                            <span className="text-[var(--text-tertiary)]">None</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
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
