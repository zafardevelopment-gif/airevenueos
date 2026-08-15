import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardHeader, Badge, StatTile, EmptyState } from '@arvo/ui';
import { roleCan } from '@arvo/config';
import { requireSession, supabaseServer } from '@/lib/auth';
import {
  SubscriptionControls,
  type PlanOption,
  type SubscriptionSnapshot,
} from './subscription-controls';

export const metadata: Metadata = { title: 'Billing' };

const STATUS_TONE: Record<string, 'teal' | 'amber' | 'coral' | 'steel'> = {
  trialing: 'amber',
  active: 'teal',
  past_due: 'coral',
  cancelled: 'steel',
};

const INVOICE_TONE: Record<string, 'teal' | 'amber' | 'coral' | 'steel'> = {
  draft: 'steel',
  open: 'amber',
  paid: 'teal',
  void: 'steel',
  uncollectible: 'coral',
};

/**
 * Plan & invoices (screen 50).
 *
 * Invoices remain read-only — status changes arrive through the checkout /
 * webhook path (service role), never a client update. Subscription *management*
 * is no longer read-only: `SubscriptionControls` can now start a real Razorpay
 * subscription, change plan, and cancel. Nothing on this page grants
 * entitlement, though — that happens only in `/api/webhooks/razorpay`, when the
 * provider confirms the mandate.
 */
export default async function BillingPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: subscription } = await supabase
    .from('subscriptions')
    .select(
      'id, status, current_period_start, current_period_end, trial_ends_at, cancel_at_period_end, plan_id, provider_subscription_id, pending_plan_id, pending_plan_effective_at',
    )
    .eq('tenant_id', session.tenantId)
    .maybeSingle();

  /*
   * The whole active catalogue, not just the current plan — the change-plan
   * control needs every option, and `plans_select` is `using (true)` so one
   * query serves both.
   */
  const { data: allPlans } = await supabase
    .from('plans')
    .select('id, name, base_price, currency, billing_cycle, provider_plan_ids')
    .eq('is_active', true)
    .order('sort_order');

  const plan = allPlans?.find((p) => p.id === subscription?.plan_id) ?? null;
  const pendingPlan = subscription?.pending_plan_id
    ? (allPlans?.find((p) => p.id === subscription.pending_plan_id) ?? null)
    : null;

  const planOptions: PlanOption[] = (allPlans ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    basePrice: Number(p.base_price),
    currency: p.currency,
    billingCycle: p.billing_cycle,
    /*
     * A plan with no Razorpay counterpart can hold a trial but cannot be
     * charged for. Surfacing that in the UI beats letting the customer pick it
     * and hit a provider error at the last step.
     */
    chargeable: Boolean(
      p.provider_plan_ids &&
        typeof p.provider_plan_ids === 'object' &&
        (p.provider_plan_ids as Record<string, unknown>)['razorpay'],
    ),
  }));

  const snapshot: SubscriptionSnapshot | null = subscription
    ? {
        status: subscription.status,
        planId: subscription.plan_id,
        planName: plan?.name ?? 'Unknown plan',
        hasProviderSubscription: Boolean(subscription.provider_subscription_id),
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        currentPeriodEnd: subscription.current_period_end,
        trialEndsAt: subscription.trial_ends_at,
        pendingPlanName: pendingPlan?.name ?? null,
        pendingPlanEffectiveAt: subscription.pending_plan_effective_at,
      }
    : null;

  const canManageBilling = roleCan(session.role, 'billing.manage');

  const { data: invoices } = await supabase
    .from('invoices')
    .select('id, invoice_number, total, currency, status, period_start, period_end, created_at')
    .eq('tenant_id', session.tenantId)
    .order('created_at', { ascending: false })
    .limit(24);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Billing
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Your plan, invoices, and usage.</p>
        </div>
        <div className="flex flex-wrap gap-4 text-[13px]">
          <Link href="/settings/usage" className="text-[var(--signal-amber)] no-underline hover:underline">
            Usage & caps →
          </Link>
          <Link href="/billing/payment-methods" className="text-[var(--signal-amber)] no-underline hover:underline">
            Payment methods →
          </Link>
          <Link href="/settings/branding" className="text-[var(--signal-amber)] no-underline hover:underline">
            Branding →
          </Link>
        </div>
      </div>

      {!subscription ? (
        <EmptyState title="No plan yet" description="You are not currently on a plan." />
      ) : (
        <Card>
          <CardHeader
            title={plan?.name ?? 'Unknown plan'}
            action={<Badge tone={STATUS_TONE[subscription.status] ?? 'steel'}>{subscription.status.replace('_', ' ')}</Badge>}
          />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <StatTile
              label="Price"
              value={plan ? `₹${Number(plan.base_price).toLocaleString('en-IN')}` : '—'}
              {...(plan?.billing_cycle ? { hint: plan.billing_cycle } : {})}
            />
            <StatTile
              label="Current period"
              value={new Date(subscription.current_period_end).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
              hint="Renews or invoices on this date"
            />
            {subscription.status === 'trialing' && subscription.trial_ends_at && (
              <StatTile
                label="Trial ends"
                value={new Date(subscription.trial_ends_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
              />
            )}
          </div>
          {snapshot && canManageBilling && (
            <div className="mt-5 border-t pt-5" style={{ borderColor: 'var(--border-hairline)' }}>
              <SubscriptionControls subscription={snapshot} plans={planOptions} />
            </div>
          )}

          {snapshot && !canManageBilling && subscription.cancel_at_period_end && (
            <p className="m-0 mt-3 text-[13px] text-[var(--ember-coral)]">
              This plan will not renew after the current period ends.
            </p>
          )}
          {snapshot && !canManageBilling && (
            <p className="m-0 mt-3 text-[13px] text-[var(--text-tertiary)]">
              Ask an owner or admin on your team to change the plan or payment details.
            </p>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="Invoices" />
        {(invoices ?? []).length === 0 ? (
          <p className="m-0 text-[13px] text-[var(--text-tertiary)]">No invoices yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Invoice history</caption>
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th>Period</Th>
                  <Th>Total</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {(invoices ?? []).map((invoice) => (
                  <tr key={invoice.id} className="border-t" style={{ borderColor: 'var(--border-hairline)' }}>
                    <td className="px-3 py-2.5 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-primary)]">
                      {invoice.invoice_number}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                      {new Date(invoice.period_start).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} –{' '}
                      {new Date(invoice.period_end).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                    </td>
                    <td className="tabular px-3 py-2.5 font-[family-name:var(--font-plex-mono)] text-[var(--text-primary)]">
                      {invoice.currency} {Number(invoice.total).toLocaleString('en-IN')}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={INVOICE_TONE[invoice.status] ?? 'steel'}>{invoice.status}</Badge>
                    </td>
                  </tr>
                ))}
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
    <th scope="col" className="px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
      {children}
    </th>
  );
}
