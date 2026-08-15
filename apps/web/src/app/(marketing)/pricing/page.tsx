import type { Metadata } from 'next';
import Link from 'next/link';
import { createServerSupabase } from '@arvo/db/server';
import { cookies } from 'next/headers';
import { Card, CardHeader, Button, Badge } from '@arvo/ui';

export const metadata: Metadata = { title: 'Pricing' };

/**
 * Pricing page (screen 2).
 *
 * Reads the real `plans` catalog (migration 0017) — RLS grants `select` on
 * `plans` to every authenticated user, and this page needs it for anonymous
 * visitors too, so it reads with the anon key the same way any public page
 * would; `plans_select` policy is `using (true)`, no auth required.
 *
 * "Start free trial" carries the chosen plan's slug to signup as a query
 * param — `/signup?plan=<slug>` — which pre-selects it and threads it
 * through to `app.provision_tenant`'s new `p_plan_slug` argument (migration
 * 0019), so a tenant's first subscription reflects what they picked here
 * instead of landing with no subscription at all.
 */
export default async function PricingPage() {
  const store = await cookies();
  const supabase = createServerSupabase(store);

  const { data: plans } = await supabase
    .from('plans')
    .select('id, name, slug, billing_cycle, base_price, currency, price_per_employee, price_per_call_minute')
    .eq('is_active', true)
    .order('sort_order');

  return (
    <div className="mx-auto max-w-6xl px-6 py-20">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[36px] font-semibold leading-[42px] text-[var(--text-primary)]">
          Simple, usage-aware pricing
        </h1>
        <p className="m-0 mt-3 text-[15px] leading-[23px] text-[var(--text-secondary)]">
          Every plan starts with a free trial. No credit card required to try it.
        </p>
      </div>

      {(plans ?? []).length === 0 ? (
        <p className="mt-16 text-center text-[14px] text-[var(--text-tertiary)]">
          Pricing is being finalized — <Link href="/signup" className="text-[var(--signal-amber)]">start a free trial</Link> and we'll follow up.
        </p>
      ) : (
        <div className="mt-16 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {(plans ?? []).map((plan, i) => (
            <Card key={plan.id} className={i === 1 ? 'ring-2' : ''}>
              <CardHeader title={plan.name} action={i === 1 ? <Badge tone="amber">Most popular</Badge> : undefined} />
              <p className="tabular m-0 font-[family-name:var(--font-plex-mono)] text-[32px] font-semibold text-[var(--text-primary)]">
                {plan.currency} {Number(plan.base_price).toLocaleString('en-IN')}
                <span className="text-[14px] font-normal text-[var(--text-tertiary)]"> / {plan.billing_cycle}</span>
              </p>
              <ul className="m-0 mt-4 flex list-none flex-col gap-2 p-0 text-[13px] text-[var(--text-secondary)]">
                <li>+ {plan.currency} {Number(plan.price_per_employee).toLocaleString('en-IN')} per AI employee</li>
                <li>+ {plan.currency} {Number(plan.price_per_call_minute).toLocaleString('en-IN')} per call minute</li>
              </ul>
              <div className="mt-6">
                <Link href={`/signup?plan=${plan.slug}`} className="no-underline">
                  <Button variant={i === 1 ? 'primary' : 'secondary'} fullWidth>
                    Start free trial
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
