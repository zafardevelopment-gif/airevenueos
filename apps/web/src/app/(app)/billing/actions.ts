'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { clientEnv, serverEnv } from '@arvo/config';
import { BillingClient, audit } from '@arvo/db';
import { RazorpayPaymentsProvider, PaymentsProviderError } from '@arvo/providers';
import { requireCapability, supabaseServer } from '@/lib/auth';

/**
 * Billing actions — checkout, plan change, cancellation.
 *
 * This is the file that closes the Phase 8 "cannot take money" gap. Three
 * decisions in it are worth reading before changing anything:
 *
 * 1. **Nothing here marks a subscription `active`.** Checkout hands the
 *    customer a Razorpay authorisation URL and records the provider reference.
 *    Entitlement is granted only by `/api/webhooks/razorpay` when Razorpay
 *    confirms the mandate. A customer who opens the payment page and closes it
 *    must not end up entitled.
 *
 * 2. **Upgrades apply immediately, downgrades apply at period end.** The
 *    customer has already paid for the current period, so taking a feature away
 *    mid-period would be charging for something and then withdrawing it. This
 *    is why `subscriptions.pending_plan_id` exists (migration 0023).
 *
 * 3. **Plan changes go through the existing mandate, never cancel-and-
 *    resubscribe.** Cancelling destroys the e-mandate and forces the customer
 *    to authorise a new one, turning a one-click upgrade into a conversion step
 *    they can abandon.
 */

interface PlanRow {
  id: string;
  name: string;
  slug: string;
  billing_cycle: string;
  base_price: number | string;
  currency: string;
  provider_plan_ids: unknown;
}

/**
 * Builds the Razorpay client, or explains precisely what is missing.
 *
 * Returned as a Result rather than thrown because "payments are not set up on
 * this deployment" is a configuration state a self-hosted or pre-launch
 * instance is legitimately in — it should disable one screen, not produce a
 * 500.
 */
function razorpay(): Result<RazorpayPaymentsProvider> {
  const env = serverEnv();
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return err(
      appError(
        'PROVIDER_ERROR',
        'Online payment is not set up on this deployment yet. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET, then try again.',
      ),
    );
  }
  try {
    return ok(new RazorpayPaymentsProvider(env.RAZORPAY_KEY_ID, env.RAZORPAY_KEY_SECRET));
  } catch {
    return err(appError('PROVIDER_ERROR', 'Payment credentials were rejected as malformed.'));
  }
}

/**
 * Reads the provider-side plan id for a plan.
 *
 * A plan with no Razorpay counterpart can still be used for a free trial — it
 * only becomes a problem at the moment of charging, which is where this check
 * lives. The error names the exact field to fix because the person who hits it
 * is a platform admin who forgot a step, not a customer.
 */
function providerPlanId(plan: PlanRow, provider: 'razorpay' | 'stripe'): Result<string> {
  const map = plan.provider_plan_ids;
  const value =
    typeof map === 'object' && map !== null
      ? (map as Record<string, unknown>)[provider]
      : undefined;

  if (typeof value !== 'string' || !value) {
    return err(
      appError(
        'PROVIDER_ERROR',
        `The "${plan.name}" plan is not linked to ${provider} yet. A platform admin needs to create it in ${provider} and save its id in the plan's provider_plan_ids.`,
      ),
    );
  }
  return ok(value);
}

function billingCycleOf(plan: PlanRow): 'monthly' | 'annual' {
  return plan.billing_cycle === 'annual' ? 'annual' : 'monthly';
}

/**
 * Surfaces a provider failure without leaking internals.
 *
 * `PaymentsProviderError` messages are written to be shown to a user — they name
 * the field or the plan that is wrong. Anything else is unexpected and gets
 * generic copy, because an unrecognised throw may carry a stack trace or a URL
 * with credentials in it.
 */
function providerError(cause: unknown): ReturnType<typeof appError> {
  if (cause instanceof PaymentsProviderError) {
    return appError('PROVIDER_ERROR', cause.message);
  }
  console.error('[billing] unexpected payment provider failure', cause);
  return appError('INTERNAL', 'We could not reach the payment provider. Try again in a moment.');
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

const startCheckoutSchema = z.object({
  /** Omitted means "subscribe to the plan I am already on" — the trial-to-paid path. */
  planId: z.string().uuid().optional(),
});

export interface CheckoutRedirect {
  checkoutUrl: string;
}

/**
 * Starts a Razorpay subscription and returns the authorisation URL.
 *
 * The caller redirects the browser there. We deliberately do not redirect from
 * the server action: the client needs to know the URL is external so it can
 * warn on unsaved state, and a server redirect to a third-party host is harder
 * to test.
 */
export async function startCheckout(formData: FormData): Promise<Result<CheckoutRedirect>> {
  const session = await requireCapability('billing.manage');

  const parsed = startCheckoutSchema.safeParse({
    planId: formData.get('planId') ?? undefined,
  });
  if (!parsed.success) return err(appError('VALIDATION', 'That plan is not valid.'));

  const client = razorpay();
  if (!client.ok) return client;

  const { data: subscription, error: readError } =
    await BillingClient.getSubscriptionForCheckout(session.tenantId);

  if (readError) return err(appError('INTERNAL', 'We could not read your subscription.'));
  if (!subscription) {
    return err(
      appError('NOT_FOUND', 'You are not on a plan yet. Pick one from the pricing page first.'),
    );
  }

  if (subscription.provider_subscription_id && subscription.status === 'active') {
    return err(
      appError(
        'CONFLICT',
        'You already have an active subscription. Use "Change plan" instead of starting a new one.',
      ),
    );
  }

  // Target plan: the one requested, else the plan already on the subscription.
  let targetPlan: PlanRow | null = null;
  if (parsed.data.planId && parsed.data.planId !== subscription.plan_id) {
    const { data } = await BillingClient.getPlanById(parsed.data.planId);
    if (!data || !data.is_active) {
      return err(appError('NOT_FOUND', 'That plan is no longer available.'));
    }
    targetPlan = data as PlanRow;
  } else {
    const current = subscription.plan as unknown as PlanRow | null;
    if (!current) return err(appError('INTERNAL', 'Your plan could not be loaded.'));
    targetPlan = current;
  }

  const providerPlan = providerPlanId(targetPlan, 'razorpay');
  if (!providerPlan.ok) return providerPlan;

  /*
   * Do not charge for a period the tenant already has. If the trial has not
   * expired, billing starts the moment it does; the adapter drops a start date
   * that has already passed, so a lapsed trial bills immediately.
   */
  const trialEnd = subscription.trial_ends_at ? new Date(subscription.trial_ends_at) : null;
  const billingStartsAt = trialEnd && trialEnd.getTime() > Date.now() ? trialEnd : undefined;

  /*
   * Razorpay uses this to send the mandate authorisation and every pre-debit
   * notification, so it must be the real billing contact. Read from
   * `user_profiles` rather than the JWT because the access-token claims
   * (ArvoClaims) deliberately carry only authorisation facts, not PII.
   */
  const supabase = await supabaseServer();
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('email, full_name')
    .eq('id', session.userId)
    .maybeSingle();

  if (!profile?.email) {
    return err(
      appError('VALIDATION', 'Add an email address to your profile before subscribing.'),
    );
  }

  let checkout;
  try {
    checkout = await client.value.createCheckoutSession({
      tenantId: session.tenantId,
      planId: targetPlan.id,
      providerPlanId: providerPlan.value,
      billingCycle: billingCycleOf(targetPlan),
      successUrl: `${clientEnv.NEXT_PUBLIC_APP_URL}/billing?checkout=success`,
      cancelUrl: `${clientEnv.NEXT_PUBLIC_APP_URL}/billing?checkout=cancelled`,
      customerEmail: profile.email,
      ...(profile.full_name ? { customerName: profile.full_name } : {}),
      ...(billingStartsAt ? { billingStartsAt } : {}),
    });
  } catch (cause) {
    return err(providerError(cause));
  }

  /*
   * Record the provider reference so the webhook can find this row, and — when
   * checkout is for a *different* plan than the current one — park the target
   * plan as pending. The webhook promotes it on activation. Writing plan_id
   * directly here would upgrade a tenant who never completes payment.
   */
  const { error: writeError } = await BillingClient.attachProviderSubscription(session.tenantId, {
    payment_provider: 'razorpay',
    provider_subscription_id: checkout.sessionId,
    ...(targetPlan.id !== subscription.plan_id
      ? {
          pending_plan_id: targetPlan.id,
          pending_plan_effective_at: (billingStartsAt ?? new Date()).toISOString(),
        }
      : {}),
  });

  if (writeError) {
    /*
     * The subscription exists at Razorpay but we failed to record it. Do not
     * return success — the customer would authorise a mandate we cannot match
     * to their account. Loud log, because reconciliation is manual.
     */
    console.error('[billing] created provider subscription but failed to persist reference', {
      tenantId: session.tenantId,
      providerSubscriptionId: checkout.sessionId,
      error: writeError.message,
    });
    return err(
      appError(
        'INTERNAL',
        'We started the payment but could not save it. Do not pay yet — contact support with this time and we will fix it.',
      ),
    );
  }

  await audit({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    action: 'subscription.checkout',
    resourceType: 'subscription',
    resourceId: subscription.id,
    afterState: { plan_id: targetPlan.id, provider_subscription_id: checkout.sessionId },
  });

  revalidatePath('/billing');
  return ok({ checkoutUrl: checkout.checkoutUrl });
}

// ---------------------------------------------------------------------------
// Plan change
// ---------------------------------------------------------------------------

const changePlanSchema = z.object({ planId: z.string().uuid('Pick a plan.') });

export async function changePlan(formData: FormData): Promise<Result<{ scheduled: boolean }>> {
  const session = await requireCapability('billing.manage');

  const parsed = changePlanSchema.safeParse({ planId: formData.get('planId') });
  if (!parsed.success) {
    return err(appError('VALIDATION', parsed.error.issues[0]?.message ?? 'Pick a plan.', {
      field: 'planId',
    }));
  }

  const { data: subscription } = await BillingClient.getSubscriptionForCheckout(session.tenantId);
  if (!subscription) return err(appError('NOT_FOUND', 'You are not on a plan yet.'));

  if (parsed.data.planId === subscription.plan_id) {
    return err(appError('CONFLICT', 'You are already on that plan.'));
  }

  const { data: nextPlanRow } = await BillingClient.getPlanById(parsed.data.planId);
  if (!nextPlanRow || !nextPlanRow.is_active) {
    return err(appError('NOT_FOUND', 'That plan is no longer available.'));
  }
  const nextPlan = nextPlanRow as PlanRow;
  const currentPlan = subscription.plan as unknown as PlanRow | null;

  /*
   * A tenant still on trial has no mandate to modify — there is nothing at the
   * provider yet. Switching plans is then just a database write, and they pay
   * for whatever plan they are on when the trial ends.
   */
  if (!subscription.provider_subscription_id || subscription.status === 'trialing') {
    const { error } = await BillingClient.setPlanImmediately(session.tenantId, nextPlan.id);
    if (error) return err(appError('INTERNAL', 'We could not change your plan.'));

    await audit({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      action: 'subscription.plan_changed',
      resourceType: 'subscription',
      resourceId: subscription.id,
      beforeState: { plan_id: subscription.plan_id },
      afterState: { plan_id: nextPlan.id, applied: 'immediate', during_trial: true },
    });

    revalidatePath('/billing');
    return ok({ scheduled: false });
  }

  /*
   * Upgrade or downgrade? Compared on base price, which is the only figure both
   * plans are guaranteed to have. Usage rates can move in either direction, so
   * an "upgrade" here means "committing to pay more per period" — the condition
   * under which taking effect immediately is fair to the customer.
   */
  const currentPrice = Number(currentPlan?.base_price ?? 0);
  const nextPrice = Number(nextPlan.base_price);
  const isUpgrade = nextPrice > currentPrice;

  const providerPlan = providerPlanId(nextPlan, 'razorpay');
  if (!providerPlan.ok) return providerPlan;

  const client = razorpay();
  if (!client.ok) return client;

  try {
    await client.value.changeSubscriptionPlan({
      providerSubscriptionId: subscription.provider_subscription_id,
      providerPlanId: providerPlan.value,
      when: isUpgrade ? 'immediate' : 'cycle_end',
    });
  } catch (cause) {
    return err(providerError(cause));
  }

  const effectiveAt = isUpgrade ? new Date() : new Date(subscription.current_period_end);

  const { error } = isUpgrade
    ? await BillingClient.setPlanImmediately(session.tenantId, nextPlan.id)
    : await BillingClient.schedulePlanChange(
        session.tenantId,
        nextPlan.id,
        effectiveAt.toISOString(),
      );

  if (error) {
    /*
     * The provider accepted the change but our row is stale. The webhook
     * (`subscription.updated`) reconciles this, so this is recoverable — but it
     * must be visible, since until it fires the UI shows the old plan.
     */
    console.error('[billing] provider plan change succeeded but local write failed', {
      tenantId: session.tenantId,
      error: error.message,
    });
    return err(
      appError(
        'INTERNAL',
        'Your plan changed with the payment provider but our records lag behind. Refresh in a minute.',
      ),
    );
  }

  await audit({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    action: 'subscription.plan_changed',
    resourceType: 'subscription',
    resourceId: subscription.id,
    beforeState: { plan_id: subscription.plan_id },
    afterState: {
      plan_id: nextPlan.id,
      applied: isUpgrade ? 'immediate' : 'cycle_end',
      effective_at: effectiveAt.toISOString(),
    },
  });

  revalidatePath('/billing');
  return ok({ scheduled: !isUpgrade });
}

/** Undoes a scheduled downgrade before it takes effect. */
export async function cancelScheduledPlanChange(): Promise<Result<null>> {
  const session = await requireCapability('billing.manage');

  const { data: subscription } = await BillingClient.getSubscriptionForCheckout(session.tenantId);
  if (!subscription?.pending_plan_id) {
    return err(appError('NOT_FOUND', 'There is no scheduled plan change to cancel.'));
  }

  const currentPlan = subscription.plan as unknown as PlanRow | null;
  if (!currentPlan) return err(appError('INTERNAL', 'Your plan could not be loaded.'));

  const providerPlan = providerPlanId(currentPlan, 'razorpay');
  if (!providerPlan.ok) return providerPlan;

  if (subscription.provider_subscription_id) {
    const client = razorpay();
    if (!client.ok) return client;
    try {
      // Point the mandate back at the plan they are on today.
      await client.value.changeSubscriptionPlan({
        providerSubscriptionId: subscription.provider_subscription_id,
        providerPlanId: providerPlan.value,
        when: 'cycle_end',
      });
    } catch (cause) {
      return err(providerError(cause));
    }
  }

  const { error } = await BillingClient.clearScheduledPlanChange(session.tenantId);
  if (error) return err(appError('INTERNAL', 'We could not cancel the scheduled change.'));

  revalidatePath('/billing');
  return ok(null);
}

// ---------------------------------------------------------------------------
// Cancellation
// ---------------------------------------------------------------------------

/**
 * Cancels at the end of the paid period — never immediately.
 *
 * The refund policy promises access through the period already paid for, so an
 * immediate cancellation here would contradict a published commitment. Genuine
 * immediate cancellation belongs to an admin action accompanied by a refund.
 */
export async function cancelSubscription(): Promise<Result<null>> {
  const session = await requireCapability('billing.manage');

  const { data: subscription } = await BillingClient.getSubscriptionForCheckout(session.tenantId);
  if (!subscription) return err(appError('NOT_FOUND', 'You are not on a plan yet.'));
  if (subscription.status === 'cancelled') {
    return err(appError('CONFLICT', 'This subscription is already cancelled.'));
  }

  if (subscription.provider_subscription_id) {
    const client = razorpay();
    if (!client.ok) return client;
    try {
      await client.value.cancelSubscription(subscription.provider_subscription_id, {
        atCycleEnd: true,
      });
    } catch (cause) {
      return err(providerError(cause));
    }
  }

  const { error } = await BillingClient.setCancelAtPeriodEnd(session.tenantId, true);
  if (error) return err(appError('INTERNAL', 'We could not cancel your subscription.'));

  await audit({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    action: 'subscription.cancelled',
    resourceType: 'subscription',
    resourceId: subscription.id,
    afterState: {
      cancel_at_period_end: true,
      access_until: subscription.current_period_end,
    },
  });

  revalidatePath('/billing');
  return ok(null);
}

/** Reverses a pending cancellation while the period is still running. */
export async function resumeSubscription(): Promise<Result<null>> {
  const session = await requireCapability('billing.manage');

  const { data: subscription } = await BillingClient.getSubscriptionForCheckout(session.tenantId);
  if (!subscription) return err(appError('NOT_FOUND', 'You are not on a plan yet.'));
  if (!subscription.cancel_at_period_end) {
    return err(appError('CONFLICT', 'This subscription is not scheduled to cancel.'));
  }

  /*
   * Razorpay has no "un-cancel" for a subscription already marked to cancel at
   * cycle end — the mandate has to be authorised again. Say so plainly instead
   * of clearing the flag locally and leaving the customer with a local row that
   * claims active while the provider stops charging.
   */
  if (subscription.provider_subscription_id && subscription.status === 'active') {
    return err(
      appError(
        'PROVIDER_ERROR',
        'Your bank mandate was already cancelled with the payment provider. Start checkout again to resume — you will not be charged twice for the current period.',
      ),
    );
  }

  const { error } = await BillingClient.setCancelAtPeriodEnd(session.tenantId, false);
  if (error) return err(appError('INTERNAL', 'We could not resume your subscription.'));

  await audit({
    tenantId: session.tenantId,
    actorUserId: session.userId,
    action: 'subscription.cancel_reverted',
    resourceType: 'subscription',
    resourceId: subscription.id,
    afterState: { cancel_at_period_end: false },
  });

  revalidatePath('/billing');
  return ok(null);
}
