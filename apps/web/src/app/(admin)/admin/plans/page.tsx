import type { Metadata } from 'next';
import { Card, CardHeader, Badge } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { PlanForm } from './plan-form';

export const metadata: Metadata = { title: 'Plans' };

/** Plans & pricing configuration (screen 63). Platform-wide catalog — see migration 0017. */
export default async function AdminPlansPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: plans } = await supabase
    .from('plans')
    .select('id, name, slug, billing_cycle, base_price, currency, price_per_employee, price_per_call_minute, is_active')
    .order('sort_order');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Plans & pricing
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Platform-wide plan catalog every tenant subscribes from.</p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {(plans ?? []).map((plan) => (
          <Card key={plan.id}>
            <CardHeader title={plan.name} action={<Badge tone={plan.is_active ? 'teal' : 'steel'}>{plan.is_active ? 'Active' : 'Inactive'}</Badge>} />
            <p className="tabular m-0 font-[family-name:var(--font-plex-mono)] text-[20px] font-semibold text-[var(--text-primary)]">
              {plan.currency} {Number(plan.base_price).toLocaleString('en-IN')}
              <span className="text-[13px] font-normal text-[var(--text-tertiary)]"> / {plan.billing_cycle}</span>
            </p>
            <p className="m-0 mt-2 text-[12px] text-[var(--text-tertiary)]">
              +{plan.currency} {Number(plan.price_per_employee).toLocaleString('en-IN')}/employee ·{' '}
              +{plan.currency} {Number(plan.price_per_call_minute).toLocaleString('en-IN')}/call minute
            </p>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="New plan" />
        <PlanForm />
      </Card>
    </div>
  );
}
