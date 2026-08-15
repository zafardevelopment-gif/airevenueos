import type { Metadata } from 'next';
import { Card, CardHeader, Badge } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { ProviderConfigForm } from './provider-config-form';
import { DeactivateButton } from './deactivate-button';

export const metadata: Metadata = { title: 'Providers' };

/**
 * AI model & provider configuration (screen 64, brief §12).
 *
 * Manages platform-default `provider_configs` rows (tenant_id = null) — the
 * fallback every tenant's `ProviderResolver.load()` call uses when it has no
 * tenant-specific override (packages/providers/src/resolver.ts).
 */
export default async function AdminProvidersPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: configs } = await supabase
    .from('provider_configs')
    .select('id, category, provider, model, priority, is_active, secret_ref')
    .is('tenant_id', null)
    .order('category')
    .order('priority');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Providers
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Platform-wide defaults for every AI/telephony/messaging provider category.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(configs ?? []).map((config) => (
          <Card key={config.id}>
            <CardHeader
              title={`${config.category} — ${config.provider}`}
              action={
                <div className="flex items-center gap-2">
                  <Badge tone={config.is_active ? 'teal' : 'steel'}>{config.is_active ? 'Active' : 'Inactive'}</Badge>
                  {config.is_active && <DeactivateButton id={config.id} />}
                </div>
              }
            />
            <p className="m-0 text-[13px] text-[var(--text-secondary)]">
              {config.model ?? 'Default model'} · priority {config.priority}
            </p>
            <p className="m-0 mt-1 text-[12px] text-[var(--text-tertiary)]">
              {config.secret_ref ? 'API key stored in vault' : 'No API key configured — falls back to platform env vars'}
            </p>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Add or update a provider" />
        <ProviderConfigForm />
      </Card>
    </div>
  );
}
