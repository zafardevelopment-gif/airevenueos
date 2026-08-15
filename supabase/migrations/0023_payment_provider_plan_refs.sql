-- 0023_payment_provider_plan_refs
--
-- Closes the Phase 8 "live checkout" gap at the schema level.
--
-- Two things were missing before real payment collection could work:
--
--   1. Nothing mapped a row in our `plans` catalog to the corresponding plan
--      object inside the payment provider. Razorpay Subscriptions requires a
--      `plan_id` that exists on Razorpay's side (`plan_XXXXXXXX`) — it will
--      not accept our uuid. Stripe has the same shape with `price_XXXX`.
--
--   2. Nothing could represent a plan change scheduled for the end of the
--      current cycle. A tenant upgrading mid-month is charged immediately and
--      switches immediately; a tenant downgrading keeps what they paid for
--      until the period ends, and the new plan takes effect after. The second
--      case needs somewhere to hold the incoming plan until the provider
--      confirms the switch.
--
-- Both are additive and nullable, so existing rows and the trial-only path
-- keep working untouched.

-- ---------------------------------------------------------------------------
-- plans.provider_plan_ids
-- ---------------------------------------------------------------------------

/*
 * Provider-keyed rather than two typed columns (`razorpay_plan_id`,
 * `stripe_price_id`) deliberately: this codebase resolves providers behind an
 * interface (packages/providers/src/resolver.ts) and adding a provider should
 * not require a migration. The shape is { "razorpay": "plan_x", "stripe": "price_y" }.
 *
 * The check constraint enforces that shape — a flat object of non-empty
 * strings — because a malformed value here surfaces as a confusing 400 from
 * the provider's API rather than as a validation error at write time.
 */
alter table plans
  add column provider_plan_ids jsonb not null default '{}'::jsonb;

alter table plans
  add constraint plans_provider_plan_ids_shape check (
    jsonb_typeof(provider_plan_ids) = 'object'
    and not exists (
      select 1
      from jsonb_each(provider_plan_ids) as entry(key, value)
      where jsonb_typeof(entry.value) <> 'string'
         or length(trim(entry.value #>> '{}')) = 0
    )
  );

comment on column plans.provider_plan_ids is
  'Map of payment provider name -> that provider''s plan/price identifier, e.g. {"razorpay":"plan_abc123"}. Required before a plan can be checked out; a plan with no entry for the active provider can still be used for trials.';

-- ---------------------------------------------------------------------------
-- subscriptions: scheduled plan change
-- ---------------------------------------------------------------------------

alter table subscriptions
  add column pending_plan_id uuid references plans(id) on delete restrict,
  add column pending_plan_effective_at timestamptz;

/*
 * The two columns are meaningless apart — a pending plan with no effective
 * date cannot be applied, and a date with no plan has nothing to apply. A
 * check constraint is cheaper than defending against the half-populated case
 * at every read site.
 */
alter table subscriptions
  add constraint subscriptions_pending_plan_pair check (
    (pending_plan_id is null) = (pending_plan_effective_at is null)
  );

comment on column subscriptions.pending_plan_id is
  'Plan taking effect at the end of the current period (downgrades). Immediate upgrades write plan_id directly and leave this null. Cleared by the payment webhook once the provider confirms the switch.';

-- Lets the billing worker find subscriptions whose scheduled change is due
-- without scanning the table.
create index subscriptions_pending_plan_idx
  on subscriptions(pending_plan_effective_at)
  where pending_plan_id is not null;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

/*
 * No new policies needed. `plans` is already readable by everyone and
 * writable only by platform admins; `subscriptions` is already tenant-scoped
 * for read and service-role-only for write (0017). The new columns inherit
 * both, which is the intent: a tenant may SEE that a plan change is scheduled
 * but may not write the scheduling columns directly — only the checkout server
 * action and the payment webhook may, both of which go through the service
 * role after verifying the provider's response.
 */
