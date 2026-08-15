import { serviceClient } from './internal/service-client';
import type { Database } from './generated/database.types';

/**
 * Service-role surface for billing writes.
 *
 * This is the fifth — and, by intent, final — sanctioned service-role surface,
 * alongside `internal/`, `webhook-client.ts`, `notify.ts` and
 * `admin-provisioning-client.ts`. It exists because migration 0017 makes
 * `subscriptions` deliberately **read-only to authenticated clients**: a tenant
 * may see its own subscription but may never write it, since a client-writable
 * subscription row is a client-writable entitlement.
 *
 * That leaves checkout with a problem. Recording "this tenant's subscription is
 * now attached to Razorpay subscription sub_xyz" is a legitimate write that
 * happens in response to a *verified provider response*, not to user input —
 * exactly the situation `WebhookClient` was built for, except the trigger is an
 * outbound call rather than an inbound webhook. Rather than widen the RLS policy
 * (which would expose entitlement writes to every authenticated user forever),
 * the write goes through here.
 *
 * Every method therefore takes an explicit `tenantId` and filters on it, so a
 * caller cannot reach another tenant's subscription even by passing the wrong
 * subscription id. Callers must have already verified `billing.manage` on the
 * session — this module trusts its caller, which is why it lives in `db` and
 * not somewhere a route handler could reach casually.
 */
export const BillingClient = {
  /**
   * Reads the tenant's subscription plus the plan details a checkout needs.
   *
   * Deliberately one query with a join rather than two: the plan's
   * `provider_plan_ids` and `billing_cycle` are needed in the same breath as the
   * subscription's provider reference, and a split read can observe them from
   * two different points in time if a platform admin edits the plan in between.
   */
  async getSubscriptionForCheckout(tenantId: string) {
    return serviceClient()
      .from('subscriptions')
      .select(
        `
        id, tenant_id, plan_id, status, payment_provider,
        provider_customer_id, provider_subscription_id,
        current_period_start, current_period_end, trial_ends_at,
        cancel_at_period_end, pending_plan_id, pending_plan_effective_at,
        plan:plans!subscriptions_plan_id_fkey (
          id, name, slug, billing_cycle, base_price, currency, provider_plan_ids
        )
      `,
      )
      .eq('tenant_id', tenantId)
      .maybeSingle();
  },

  async getPlanById(planId: string) {
    return serviceClient()
      .from('plans')
      .select('id, name, slug, billing_cycle, base_price, currency, is_active, provider_plan_ids')
      .eq('id', planId)
      .maybeSingle();
  },

  /**
   * Attaches a provider subscription reference to our row.
   *
   * Note what this does NOT do: it does not set `status = 'active'`. At this
   * point the customer has been handed an authorisation URL but has not
   * necessarily completed the mandate — Razorpay only reports success via the
   * `subscription.activated` webhook. Marking the row active here would grant
   * entitlements to someone who abandoned the checkout page.
   */
  async attachProviderSubscription(
    tenantId: string,
    patch: {
      payment_provider: 'razorpay' | 'stripe';
      provider_subscription_id: string;
      /** Set when checkout is for a different plan than the current one. */
      pending_plan_id?: string;
      pending_plan_effective_at?: string;
    },
  ) {
    return serviceClient()
      .from('subscriptions')
      .update(patch as Database['public']['Tables']['subscriptions']['Update'])
      .eq('tenant_id', tenantId);
  },

  /** Applied immediately for upgrades, where the provider switches plan now. */
  async setPlanImmediately(tenantId: string, planId: string) {
    return serviceClient()
      .from('subscriptions')
      .update({
        plan_id: planId,
        pending_plan_id: null,
        pending_plan_effective_at: null,
      } as Database['public']['Tables']['subscriptions']['Update'])
      .eq('tenant_id', tenantId);
  },

  /** Scheduled for downgrades, where the tenant keeps what they paid for. */
  async schedulePlanChange(tenantId: string, planId: string, effectiveAt: string) {
    return serviceClient()
      .from('subscriptions')
      .update({
        pending_plan_id: planId,
        pending_plan_effective_at: effectiveAt,
      } as Database['public']['Tables']['subscriptions']['Update'])
      .eq('tenant_id', tenantId);
  },

  async clearScheduledPlanChange(tenantId: string) {
    return serviceClient()
      .from('subscriptions')
      .update({
        pending_plan_id: null,
        pending_plan_effective_at: null,
      } as Database['public']['Tables']['subscriptions']['Update'])
      .eq('tenant_id', tenantId);
  },

  async setCancelAtPeriodEnd(tenantId: string, cancelAtPeriodEnd: boolean) {
    return serviceClient()
      .from('subscriptions')
      .update({
        cancel_at_period_end: cancelAtPeriodEnd,
      } as Database['public']['Tables']['subscriptions']['Update'])
      .eq('tenant_id', tenantId);
  },
};
