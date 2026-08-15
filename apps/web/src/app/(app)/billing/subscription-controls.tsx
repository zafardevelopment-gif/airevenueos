'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert, SelectField, Badge } from '@arvo/ui';
import {
  startCheckout,
  changePlan,
  cancelScheduledPlanChange,
  cancelSubscription,
  resumeSubscription,
} from './actions';

export interface PlanOption {
  id: string;
  name: string;
  basePrice: number;
  currency: string;
  billingCycle: string;
  /** False when no payment-provider plan is linked — cannot be charged for. */
  chargeable: boolean;
}

export interface SubscriptionSnapshot {
  status: string;
  planId: string;
  planName: string;
  hasProviderSubscription: boolean;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  pendingPlanName: string | null;
  pendingPlanEffectiveAt: string | null;
}

/**
 * Subscription management (screen 50, previously read-only).
 *
 * The three actions here are deliberately not merged into one "manage
 * subscription" button:
 *
 *   - **Subscribe** exists only while there is no live mandate. It leaves the
 *     app for Razorpay's hosted authorisation page, which is why it is a
 *     `window.location.assign` and not a router navigation — a client-side
 *     route change to an external host silently fails.
 *   - **Change plan** requires a mandate to already exist, and the copy differs
 *     for upgrade versus downgrade because the timing differs. Telling the
 *     customer *when* a change applies before they confirm is the difference
 *     between a plan change and a billing complaint.
 *   - **Cancel** never takes effect immediately, matching the published refund
 *     policy.
 */
export function SubscriptionControls({
  subscription,
  plans,
}: {
  subscription: SubscriptionSnapshot;
  plans: readonly PlanOption[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');

  const currentPlan = plans.find((p) => p.id === subscription.planId);
  const otherPlans = plans.filter((p) => p.id !== subscription.planId);
  const selected = otherPlans.find((p) => p.id === selectedPlanId);

  const isUpgrade =
    selected && currentPlan ? selected.basePrice > currentPlan.basePrice : undefined;

  const needsMandate =
    !subscription.hasProviderSubscription || subscription.status === 'trialing';

  function run(action: () => Promise<void>) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      await action();
    });
  }

  function onSubscribe(planId?: string) {
    run(async () => {
      const formData = new FormData();
      if (planId) formData.set('planId', planId);
      const result = await startCheckout(formData);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      // External host — a router push would not leave the app.
      window.location.assign(result.value.checkoutUrl);
    });
  }

  function onChangePlan() {
    if (!selectedPlanId) return;
    run(async () => {
      const formData = new FormData();
      formData.set('planId', selectedPlanId);
      const result = await changePlan(formData);
      if (!result.ok) {
        setError(result.error.message);
        return;
      }
      setNotice(
        result.value.scheduled
          ? 'Your new plan starts when the current period ends. Nothing changes until then.'
          : 'Your plan has been upgraded and is active now.',
      );
      setSelectedPlanId('');
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="That did not go through">
          {error}
        </Alert>
      )}
      {notice && <Alert tone="teal" title="Done">{notice}</Alert>}

      {subscription.pendingPlanName && subscription.pendingPlanEffectiveAt && (
        <Alert tone="amber" title={`Switching to ${subscription.pendingPlanName}`}>
          <span>
            Takes effect on{' '}
            {new Date(subscription.pendingPlanEffectiveAt).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'long',
            })}
            . You keep your current plan until then.
          </span>
          <div className="mt-3">
            <Button
              variant="secondary"
              size="sm"
              loading={pending}
              onClick={() =>
                run(async () => {
                  const result = await cancelScheduledPlanChange();
                  if (result.ok) {
                    setNotice('Scheduled plan change cancelled.');
                    router.refresh();
                  } else setError(result.error.message);
                })
              }
            >
              Keep my current plan
            </Button>
          </div>
        </Alert>
      )}

      {needsMandate ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            {subscription.status === 'trialing' && subscription.trialEndsAt
              ? `Your trial runs to ${new Date(subscription.trialEndsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}. Set up payment now and billing starts only after it ends — you will not be charged twice.`
              : 'Set up payment to keep your assistants running.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" loading={pending} onClick={() => onSubscribe()}>
              Set up payment
            </Button>
          </div>
        </div>
      ) : null}

      {otherPlans.length > 0 && (
        <div className="flex flex-col gap-3 border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
          <SelectField
            label="Change plan"
            name="planId"
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            options={[
              { value: '', label: 'Select a plan…' },
              ...otherPlans.map((p) => ({
                value: p.id,
                label: `${p.name} — ${p.currency} ${p.basePrice.toLocaleString('en-IN')} / ${p.billingCycle}${p.chargeable ? '' : ' (not available yet)'}`,
              })),
            ]}
          />

          {selected && (
            <p className="m-0 text-[13px] text-[var(--text-secondary)]">
              {!selected.chargeable ? (
                <span className="text-[var(--ember-coral)]">
                  This plan is not connected to the payment provider yet, so it cannot be billed.
                </span>
              ) : needsMandate ? (
                <>You will be taken to the payment page to authorise {selected.name}.</>
              ) : isUpgrade ? (
                <>
                  <Badge tone="teal">Upgrade</Badge> Applies immediately. You are charged the
                  difference for the rest of this period.
                </>
              ) : (
                <>
                  <Badge tone="amber">Downgrade</Badge> Applies on{' '}
                  {new Date(subscription.currentPeriodEnd).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                  })}
                  . You keep your current plan until then — no refund is due because nothing is
                  taken away early.
                </>
              )}
            </p>
          )}

          <div>
            <Button
              variant="secondary"
              loading={pending}
              disabled={!selectedPlanId || selected?.chargeable === false}
              onClick={() => (needsMandate ? onSubscribe(selectedPlanId) : onChangePlan())}
            >
              {needsMandate ? 'Continue to payment' : 'Change plan'}
            </Button>
          </div>
        </div>
      )}

      <div className="border-t pt-4" style={{ borderColor: 'var(--border-hairline)' }}>
        {subscription.cancelAtPeriodEnd ? (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-[13px] text-[var(--ember-coral)]">
              Cancelling on{' '}
              {new Date(subscription.currentPeriodEnd).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'long',
              })}
              . You keep full access until then.
            </p>
            <div>
              <Button
                variant="secondary"
                size="sm"
                loading={pending}
                onClick={() =>
                  run(async () => {
                    const result = await resumeSubscription();
                    if (result.ok) {
                      setNotice('Your subscription will continue.');
                      router.refresh();
                    } else setError(result.error.message);
                  })
                }
              >
                Don&rsquo;t cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            loading={pending}
            onClick={() =>
              run(async () => {
                const result = await cancelSubscription();
                if (result.ok) {
                  setNotice('Cancelled. You keep access until the end of this period.');
                  router.refresh();
                } else setError(result.error.message);
              })
            }
          >
            Cancel subscription
          </Button>
        )}
      </div>
    </div>
  );
}
