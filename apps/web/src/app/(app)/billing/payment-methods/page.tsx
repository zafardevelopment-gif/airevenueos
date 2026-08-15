import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, CardHeader, Alert, Badge } from '@arvo/ui';
import { requireCapability, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Payment methods' };

/**
 * Payment methods (screen 52).
 *
 * We deliberately do not render a card form. Razorpay's Subscriptions flow
 * collects the card or UPI mandate on its own hosted page, and it must stay that
 * way — a card field in our DOM would drag this application into PCI-DSS scope
 * for no benefit whatsoever.
 *
 * So this screen's job is to report mandate state and route the customer to the
 * one place that can change it: checkout, on the Billing page. What is shown
 * here is real; there is no longer a `not_configured` gap behind it, only the
 * requirement that RAZORPAY_* environment variables are set.
 */
export default async function PaymentMethodsPage() {
  const session = await requireCapability('billing.manage');
  const supabase = await supabaseServer();

  const { data: subscription } = await supabase
    .from('subscriptions')
    .select('payment_provider, provider_customer_id, provider_subscription_id, status')
    .eq('tenant_id', session.tenantId)
    .maybeSingle();

  const hasMandate = Boolean(subscription?.provider_subscription_id);

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Payment methods
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Manage how you pay for your plan.</p>
      </div>

      <Alert tone="steel" title="Your card details never touch our servers">
        Card and UPI mandates are collected and stored by our payment gateway on their own secure
        page. We keep only a reference to the mandate, which is why changing a payment method means
        authorising a new one rather than editing a saved card.
      </Alert>

      <Card>
        <CardHeader
          title="Mandate"
          action={
            hasMandate ? (
              <Badge tone={subscription?.status === 'active' ? 'teal' : 'amber'}>
                {subscription?.status === 'active' ? 'Authorised' : 'Awaiting authorisation'}
              </Badge>
            ) : (
              <Badge tone="steel">Not set up</Badge>
            )
          }
        />
        {hasMandate ? (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-[13px] text-[var(--text-secondary)]">
              Billed via {subscription?.payment_provider ?? 'our payment gateway'}.
              {subscription?.status === 'active'
                ? ' Renewals are debited automatically, and you are notified before each debit.'
                : ' We are waiting for your bank to confirm the mandate. This usually takes a few minutes.'}
            </p>
            <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
              To pay with a different card or UPI ID, cancel the current mandate on{' '}
              <Link href="/billing" className="text-[var(--signal-amber)]">
                Billing
              </Link>{' '}
              and set up payment again. Your plan and history are unaffected.
            </p>
          </div>
        ) : (
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            No payment method yet.{' '}
            <Link href="/billing" className="text-[var(--signal-amber)]">
              Set up payment
            </Link>{' '}
            to keep your assistants running after the trial.
          </p>
        )}
      </Card>

      <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
        Cancellation and refunds are covered by our{' '}
        <Link href="/refunds" className="text-[var(--signal-amber)]">
          Refund &amp; Cancellation Policy
        </Link>
        .
      </p>
    </div>
  );
}
