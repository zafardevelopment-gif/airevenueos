import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Card, CardHeader, Badge } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { TenantControls } from './tenant-controls';

export const metadata: Metadata = { title: 'Tenant detail' };

/** Tenant detail (screen 61) — status control, impersonation, recent audit trail. */
export default async function TenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePlatformAdmin();
  const { id } = await params;
  const supabase = await supabaseServer();

  const { data: tenant } = await supabase
    .from('tenants')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle();

  if (!tenant) notFound();

  const [{ data: members }, { data: recentAudit }] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('id, email, full_name, role, last_seen_at')
      .eq('tenant_id', id)
      .order('created_at'),
    supabase
      .from('audit_logs')
      .select('id, action, reason, created_at, actor_user_id')
      .eq('tenant_id', id)
      .order('created_at', { ascending: false })
      .limit(10),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/tenants"
          className="text-[13px] text-[var(--text-secondary)] no-underline hover:text-[var(--text-primary)]"
        >
          ← All tenants
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            {tenant.name}
          </h1>
          <Badge
            tone={
              tenant.status === 'active'
                ? 'teal'
                : tenant.status === 'suspended'
                  ? 'coral'
                  : 'amber'
            }
          >
            {tenant.status}
          </Badge>
        </div>
        <p className="m-0 mt-1 font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-tertiary)]">
          {tenant.slug} · {tenant.id}
        </p>
      </div>

      {tenant.status === 'suspended' && tenant.suspended_reason && (
        <div
          className="rounded-md border p-4"
          style={{
            background: 'var(--coral-tint)',
            borderColor: 'var(--coral-tint-border)',
          }}
        >
          <p className="m-0 text-[14px] font-semibold text-[var(--ember-coral)]">
            Suspended
          </p>
          <p className="m-0 mt-1 text-[13px] text-[var(--text-secondary)]">
            {tenant.suspended_reason}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Details" />
          <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[13px]">
            <Detail label="Industry" value={tenant.industry} />
            <Detail label="Country" value={tenant.country} />
            <Detail label="Currency" value={tenant.currency} />
            <Detail label="Timezone" value={tenant.timezone} />
            <Detail
              label="Setup"
              value={
                tenant.onboarded_at
                  ? `Complete · ${new Date(tenant.onboarded_at).toLocaleDateString('en-IN')}`
                  : `Step ${tenant.onboarding_step} of 9`
              }
            />
            <Detail
              label="Created"
              value={new Date(tenant.created_at).toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })}
            />
          </dl>
        </Card>

        <TenantControls
          tenantId={tenant.id}
          tenantName={tenant.name}
          status={tenant.status}
        />
      </div>

      <Card>
        <CardHeader title={`Team (${members?.length ?? 0})`} />
        {!members || members.length === 0 ? (
          <p className="m-0 text-[14px] text-[var(--text-secondary)]">No members yet.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {members.map((member) => (
              <li
                key={member.id}
                className="flex items-center justify-between gap-4 border-b py-2.5 last:border-0"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="min-w-0">
                  <p className="m-0 truncate text-[14px] text-[var(--text-primary)]">
                    {member.full_name ?? '—'}
                  </p>
                  <p className="m-0 truncate font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                    {member.email}
                  </p>
                </div>
                <Badge tone="steel">{member.role}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Recent activity" />
        {!recentAudit || recentAudit.length === 0 ? (
          <p className="m-0 text-[14px] text-[var(--text-secondary)]">
            No recorded actions yet.
          </p>
        ) : (
          <ul className="m-0 list-none p-0 font-[family-name:var(--font-plex-mono)] text-[12px]">
            {recentAudit.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap gap-x-3 border-b py-2 last:border-0"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <span className="text-[var(--text-tertiary)]">
                  {new Date(entry.created_at).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <span className="text-[var(--signal-amber)]">{entry.action}</span>
                {entry.reason && (
                  <span className="text-[var(--text-secondary)]">{entry.reason}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-[var(--text-tertiary)]">{label}</dt>
      <dd className="m-0 text-[var(--text-primary)]">{value}</dd>
    </>
  );
}
