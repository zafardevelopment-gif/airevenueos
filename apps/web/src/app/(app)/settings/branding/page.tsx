import type { Metadata } from 'next';
import { Card, CardHeader, Alert, EmptyState } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'White-label branding' };

/**
 * White-label branding settings (screen 59) — reseller sub-tenants only,
 * per the brief. A tenant sees this screen once a platform admin has set up
 * `reseller_configs` for it (apps/web/src/app/(admin)/admin/resellers/[id]).
 *
 * Read-only here: brand name/logo/support email are configured by the
 * platform admin managing the reseller relationship (screen 72), not
 * self-service by the reseller tenant itself — the markup calculation this
 * branding is tied to has billing implications a tenant should not be able
 * to silently change.
 */
export default async function BrandingPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: config } = await supabase
    .from('reseller_configs')
    .select('brand_name, brand_logo_url, brand_primary_color, support_email')
    .eq('tenant_id', session.tenantId)
    .maybeSingle();

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          White-label branding
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">How your account appears to your own sub-tenants.</p>
      </div>

      {!config ? (
        <EmptyState
          title="Not set up as a reseller"
          description="This account has no white-label configuration. Contact the platform to become a reseller."
        />
      ) : (
        <>
          <Alert tone="steel" title="Managed by the platform">
            Ask the platform to update your brand name, logo, or support email — these are configured on your
            behalf, not self-service, since they're tied to your billing markup agreement.
          </Alert>
          <Card>
            <CardHeader title="Current branding" />
            <dl className="m-0 flex flex-col gap-3 text-[13px]">
              <Row label="Brand name" value={config.brand_name} />
              <Row label="Support email" value={config.support_email} />
              <Row label="Primary color" value={config.brand_primary_color} />
            </dl>
          </Card>
        </>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-[var(--text-tertiary)]">{label}</dt>
      <dd className="m-0 text-[var(--text-primary)]">{value ?? '—'}</dd>
    </div>
  );
}
