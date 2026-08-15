-- 0017_billing
--
-- Billing & usage: plans, subscriptions, invoices, coupons, usage caps,
-- reseller markup. Payment provider integration (Razorpay/Stripe) is schema
-- + status tracking only here — see docs/PHASE-8-SUMMARY.md for the honest
-- gap on live checkout/webhooks.

-- ---------------------------------------------------------------------------
-- Plans catalog
-- ---------------------------------------------------------------------------

/*
 * Plan definitions are platform-wide, not per-tenant — a tenant subscribes to
 * one of these, it doesn't own its own copy. Only a platform admin can write
 * here (screen 63, "Plans & pricing configuration"); every tenant reads the
 * catalog to render the pricing/upgrade screen.
 */
create table plans (
  id                uuid primary key default extensions.gen_random_uuid(),
  name              text not null check (length(trim(name)) between 1 and 100),
  slug              text not null unique check (slug ~ '^[a-z0-9-]+$'),

  billing_cycle     text not null check (billing_cycle in ('monthly', 'annual')),
  base_price        numeric(12,2) not null check (base_price >= 0),
  currency          char(3) not null default 'INR',

  -- Per-AI-employee and per-calling-minute pricing (brief §"Payments").
  price_per_employee     numeric(12,2) not null default 0 check (price_per_employee >= 0),
  price_per_call_minute  numeric(12,4) not null default 0 check (price_per_call_minute >= 0),

  -- Usage caps this plan includes before overage/throttling kicks in.
  -- {calls_per_month, whatsapp_per_month, storage_gb, ai_employees}
  included_caps     jsonb not null default '{}'::jsonb,

  is_active         boolean not null default true,
  sort_order         int not null default 0,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger plans_touch
  before update on plans
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Subscriptions
-- ---------------------------------------------------------------------------

/*
 * One active subscription per tenant. Kept separate from `tenants` (rather
 * than adding plan_id directly to it) because a subscription has its own
 * lifecycle — trialing, past_due, cancelled — independent of the tenant's own
 * `status` column, which governs product access, not billing state. The two
 * are related (a `past_due` subscription eventually suspends the tenant) but
 * are not the same state machine.
 */
create table subscriptions (
  id                uuid primary key default extensions.gen_random_uuid(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  plan_id           uuid not null references plans(id) on delete restrict,

  status            text not null default 'trialing'
                       check (status in ('trialing', 'active', 'past_due', 'cancelled')),

  -- Which provider is billing this subscription — nullable during trial,
  -- before a tenant has entered payment details.
  payment_provider  text check (payment_provider in ('razorpay', 'stripe')),
  provider_customer_id      text,
  provider_subscription_id  text,

  current_period_start  timestamptz not null default now(),
  current_period_end    timestamptz not null default (now() + interval '14 days'),
  trial_ends_at          timestamptz,
  cancel_at_period_end   boolean not null default false,
  cancelled_at           timestamptz,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  unique (tenant_id)
);

create index subscriptions_tenant_idx on subscriptions(tenant_id);
create index subscriptions_status_idx on subscriptions(status, current_period_end);

create trigger subscriptions_touch
  before update on subscriptions
  for each row execute function app.touch_updated_at();

create trigger subscriptions_freeze_tenant
  before update on subscriptions
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Coupons
-- ---------------------------------------------------------------------------

create table coupons (
  id              uuid primary key default extensions.gen_random_uuid(),
  code            text not null unique check (code = upper(code)),
  description     text,

  discount_type   text not null check (discount_type in ('percent', 'fixed')),
  discount_value  numeric(12,2) not null check (discount_value > 0),

  max_redemptions int check (max_redemptions > 0),
  redemption_count int not null default 0,

  valid_from      timestamptz not null default now(),
  valid_until     timestamptz,

  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

create table coupon_redemptions (
  id          uuid primary key default extensions.gen_random_uuid(),
  coupon_id   uuid not null references coupons(id) on delete cascade,
  tenant_id   uuid not null references tenants(id) on delete cascade,
  redeemed_at timestamptz not null default now(),

  unique (coupon_id, tenant_id)
);

-- ---------------------------------------------------------------------------
-- Invoices
-- ---------------------------------------------------------------------------

/*
 * GST-compliant invoicing (brief §"Payments"). `gst_rate`/`gst_amount` are
 * separate columns rather than folded into `total` so an invoice PDF can show
 * the tax breakdown India's GST rules require, and so a future non-India
 * tenant (gst_rate = 0) doesn't need a different table shape.
 */
create table invoices (
  id              uuid primary key default extensions.gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  subscription_id uuid references subscriptions(id) on delete set null,

  invoice_number  text not null unique,

  period_start    timestamptz not null,
  period_end      timestamptz not null,

  subtotal        numeric(12,2) not null check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  gst_rate        numeric(5,4) not null default 0.18,
  gst_amount      numeric(12,2) not null default 0 check (gst_amount >= 0),
  total           numeric(12,2) not null check (total >= 0),
  currency        char(3) not null default 'INR',

  status          text not null default 'draft'
                     check (status in ('draft', 'open', 'paid', 'void', 'uncollectible')),

  coupon_id       uuid references coupons(id) on delete set null,

  payment_provider     text check (payment_provider in ('razorpay', 'stripe')),
  provider_invoice_id  text,
  paid_at              timestamptz,

  line_items      jsonb not null default '[]'::jsonb,

  created_at      timestamptz not null default now()
);

create index invoices_tenant_idx on invoices(tenant_id, created_at desc);

-- Invoice numbers are assigned server-side, sequential per tenant — a
-- client-supplied number would race and could produce duplicates GST filing
-- cannot tolerate.
create or replace function app.next_invoice_number()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_seq int;
begin
  if new.invoice_number is null or new.invoice_number = '' then
    select coalesce(count(*), 0) + 1 into v_seq
    from public.invoices where tenant_id = new.tenant_id;

    new.invoice_number := 'INV-' || to_char(now(), 'YYYYMM') || '-' ||
                           lpad(v_seq::text, 5, '0');
  end if;
  return new;
end;
$$;

create trigger invoices_autonumber
  before insert on invoices
  for each row execute function app.next_invoice_number();

create trigger invoices_freeze_tenant
  before update on invoices
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Usage caps & alerts (brief: "tenant-configurable spend/usage caps with
-- automatic throttling or notification before overage")
-- ---------------------------------------------------------------------------

create table usage_caps (
  tenant_id       uuid not null references tenants(id) on delete cascade,
  metric          usage_metric not null,

  monthly_limit   numeric(16,4) not null check (monthly_limit > 0),
  -- 'notify' warns at threshold and keeps allowing usage; 'throttle' actually
  -- blocks further usage of this metric once the limit is hit.
  action          text not null default 'notify' check (action in ('notify', 'throttle')),
  alert_threshold_pct int not null default 80 check (alert_threshold_pct between 1 and 100),

  alert_sent_at   timestamptz,

  primary key (tenant_id, metric)
);

create trigger usage_caps_freeze_tenant
  before update on usage_caps
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Reseller / white-label
-- ---------------------------------------------------------------------------

/*
 * Per-sub-tenant billing markup for a reseller. `tenants.parent_tenant_id`
 * (migration 0003) already models the one-level hierarchy; this table adds
 * only what a reseller relationship needs beyond that — how much markup this
 * sub-tenant's invoices carry, and the reseller's own branding to apply
 * instead of the platform's.
 */
create table reseller_configs (
  tenant_id         uuid primary key references tenants(id) on delete cascade,

  markup_type       text not null default 'percent' check (markup_type in ('percent', 'fixed')),
  markup_value      numeric(12,2) not null default 0 check (markup_value >= 0),

  brand_name        text,
  brand_logo_url    text,
  brand_primary_color text,
  support_email     text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger reseller_configs_touch
  before update on reseller_configs
  for each row execute function app.touch_updated_at();

/*
 * A reseller-authored sub-tenant's invoice, before the reseller's markup is
 * applied. `invoices.total` for a sub-tenant IS the marked-up amount the
 * sub-tenant pays; this column records what the platform actually charges
 * the reseller for that same billing period, so a reseller's own margin is
 * auditable rather than only computable from `markup_value` after the fact
 * (which would break if `markup_value` changes after the invoice was cut).
 */
alter table invoices add column platform_cost numeric(12,2);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

-- Plans: platform-wide catalog, readable by every authenticated user (needed
-- to render pricing/upgrade UI), writable only by platform admins.
alter table plans enable row level security;
alter table plans force  row level security;

create policy plans_select on plans for select to authenticated using (true);

create policy plans_write on plans for all to authenticated
  using (app.is_platform_admin() and not app.is_impersonating())
  with check (app.is_platform_admin() and not app.is_impersonating());

/*
 * Subscriptions and invoices are read-only to clients — owners/admins see
 * their plan and invoice history, but changing plan or marking an invoice
 * paid happens through the checkout/webhook path (service role) only.
 * Letting a client UPDATE its own subscription status would let it mark
 * itself 'active' without ever paying.
 */
alter table subscriptions enable row level security;
alter table subscriptions force  row level security;

create policy subscriptions_select on subscriptions for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

alter table invoices enable row level security;
alter table invoices force  row level security;

create policy invoices_select on invoices for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- Usage caps ARE client-configurable — a tenant choosing to throttle itself
-- at a lower spend than its plan allows is a normal, safe self-service action.
select app.apply_tenant_policies('usage_caps', array['owner', 'admin']);
select app.apply_tenant_policies('reseller_configs', array['owner', 'admin']);

-- Coupons: platform-wide, same visibility shape as plans — a tenant needs to
-- read a coupon to validate a code it was given, but never lists all coupons.
alter table coupons enable row level security;
alter table coupons force  row level security;

create policy coupons_select on coupons for select to authenticated using (true);

create policy coupons_write on coupons for all to authenticated
  using (app.is_platform_admin() and not app.is_impersonating())
  with check (app.is_platform_admin() and not app.is_impersonating());

alter table coupon_redemptions enable row level security;
alter table coupon_redemptions force  row level security;

create policy coupon_redemptions_select on coupon_redemptions for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );
-- No client write policy — redemption is recorded by the checkout/webhook
-- path (service role) only, so `redemption_count` cannot be inflated by a
-- client racing the insert.

-- ---------------------------------------------------------------------------
-- RLS coverage assertion
-- ---------------------------------------------------------------------------

do $$
declare
  offending text[];
begin
  select array_agg(format('public.%I', c.relname) order by c.relname)
    into offending
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and c.relname not in ('schema_migrations')
    and not c.relrowsecurity;

  if offending is not null then
    raise exception
      E'Row Level Security is not enabled on:\n  %',
      array_to_string(offending, E'\n  ');
  end if;
end $$;
