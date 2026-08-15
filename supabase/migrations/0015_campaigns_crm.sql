-- 0015_campaigns_crm
--
-- Campaigns, the CRM (deals, tasks), and in-app notifications.

create type campaign_status as enum
  ('draft', 'scheduled', 'running', 'paused', 'completed', 'stopped');

create table campaigns (
  id           uuid primary key default extensions.gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,

  name         text not null check (length(trim(name)) between 1 and 200),
  employee_id  uuid references ai_employees(id) on delete set null,
  product_id   uuid references products(id) on delete set null,
  channel      channel_kind not null,
  status       campaign_status not null default 'draft',

  /*
   * Sandbox campaigns run the entire dialer/scheduling logic with sandbox
   * sends only — the same "test the whole thing before it's real" property
   * every other channel has (architecture doc §8). A campaign is not
   * special-cased in the dialer; `is_sandbox` flows straight into the
   * outbound guard the same way a channel's sandbox state does.
   */
  is_sandbox   boolean not null default true,

  -- {days: ['mon','tue',...], startTime: '09:00', endTime: '19:00', timezone}
  schedule     jsonb not null default '{}'::jsonb,
  daily_limit  int check (daily_limit is null or daily_limit > 0),

  -- {maxAttempts, backoffHours: [4,24,72]} — exponential-ish backoff, tenant tunable.
  retry_policy jsonb not null default
    '{"maxAttempts": 3, "backoffHours": [4, 24, 72]}'::jsonb,

  priority     int not null default 5 check (priority between 1 and 10),

  -- {status: [...], temperature: [...], source: [...], tags: [...]} — the
  -- filter applied when a lead is added to this campaign's working set.
  lead_filter  jsonb not null default '{}'::jsonb,

  starts_at    timestamptz,
  ends_at      timestamptz,

  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

create index campaigns_tenant_idx on campaigns(tenant_id, status)
  where deleted_at is null;

create trigger campaigns_touch
  before update on campaigns
  for each row execute function app.touch_updated_at();

create trigger campaigns_freeze_tenant
  before update on campaigns
  for each row execute function app.freeze_tenant_id();

-- Deferred FK from migration 0012: conversations.campaign_id had no reference
-- because campaigns did not exist yet.
alter table conversations
  add constraint conversations_campaign_fk
  foreign key (campaign_id) references campaigns(id) on delete set null;

-- ---------------------------------------------------------------------------
-- campaign_leads — the working set + per-lead dialer state
-- ---------------------------------------------------------------------------

create table campaign_leads (
  tenant_id       uuid not null references tenants(id) on delete cascade,
  campaign_id     uuid not null references campaigns(id) on delete cascade,
  lead_id         uuid not null references leads(id) on delete cascade,

  attempt_count   int  not null default 0,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz,

  state           text not null default 'pending'
                    check (state in ('pending', 'in_progress', 'done', 'failed', 'skipped')),

  /*
   * Why a lead was skipped, not just that it was — this is the answer to
   * "why didn't my campaign call this lead" (architecture doc §4), surfaced
   * directly rather than requiring a support ticket to trace through logs.
   */
  skip_reason     text,

  primary key (campaign_id, lead_id)
);

-- The dialer's exact access path: which leads in which campaign are due now.
create index campaign_leads_due_idx
  on campaign_leads(tenant_id, campaign_id, state, next_attempt_at)
  where state = 'pending';

create trigger campaign_leads_freeze_tenant
  before update on campaign_leads
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Deals
-- ---------------------------------------------------------------------------

create table deals (
  id          uuid primary key default extensions.gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,

  lead_id     uuid references leads(id) on delete set null,
  product_id  uuid references products(id) on delete set null,

  title       text not null check (length(trim(title)) between 1 and 200),
  stage       text not null default 'discovery',
  value       numeric(14,2),
  currency    char(3),
  probability int check (probability between 0 and 100),
  expected_close_date date,

  won_at      timestamptz,
  lost_at     timestamptz,
  lost_reason text,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

create index deals_tenant_idx on deals(tenant_id, stage)
  where deleted_at is null;
create index deals_lead_idx on deals(tenant_id, lead_id);

create trigger deals_touch
  before update on deals
  for each row execute function app.touch_updated_at();

create trigger deals_freeze_tenant
  before update on deals
  for each row execute function app.freeze_tenant_id();

/*
 * won_at / lost_at are set exactly once, by moving to the corresponding
 * stage — not independently editable. A deal that is "won" with a null
 * won_at (or worse, a won_at a user can backdate arbitrarily) breaks every
 * report built on top of it.
 */
create or replace function app.stamp_deal_outcome()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage = 'won' and old.stage is distinct from 'won' then
    new.won_at := now();
  end if;
  if new.stage = 'lost' and old.stage is distinct from 'lost' then
    new.lost_at := now();
  end if;
  return new;
end;
$$;

create trigger deals_stamp_outcome
  before update on deals
  for each row execute function app.stamp_deal_outcome();

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------

create table tasks (
  id          uuid primary key default extensions.gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,

  lead_id     uuid references leads(id) on delete cascade,
  deal_id     uuid references deals(id) on delete cascade,

  title       text not null check (length(trim(title)) between 1 and 300),
  description text,
  due_at      timestamptz,
  assigned_to uuid references user_profiles(id) on delete set null,
  status      text not null default 'open' check (status in ('open', 'completed', 'cancelled')),
  created_by  uuid references user_profiles(id) on delete set null,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index tasks_tenant_idx on tasks(tenant_id, status, due_at);
create index tasks_assignee_idx on tasks(tenant_id, assigned_to, status)
  where status = 'open';

create trigger tasks_touch
  before update on tasks
  for each row execute function app.touch_updated_at();

create trigger tasks_freeze_tenant
  before update on tasks
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

/*
 * In-app notifications, keyed to a user not just a tenant — "8 leads need
 * follow-up" is a tenant-wide fact, but "this call escalated to you
 * specifically" is not something every teammate should see as unread.
 */
create table notifications (
  id         uuid primary key default extensions.gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  user_id    uuid references user_profiles(id) on delete cascade,

  kind       text not null,   -- 'escalation' | 'campaign_completed' | 'template_rejected' | ...
  title      text not null,
  body       text,
  link       text,
  severity   text not null default 'info' check (severity in ('info', 'warning', 'critical')),

  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_unread_idx
  on notifications(tenant_id, user_id, created_at desc)
  where read_at is null;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

select app.apply_tenant_policies('campaigns');

alter table campaign_leads enable row level security;
alter table campaign_leads force  row level security;

create policy campaign_leads_select on campaign_leads for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy campaign_leads_write on campaign_leads for all to authenticated
  using (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager')
  )
  with check (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager')
  );

select app.apply_tenant_policies('deals', array['owner', 'admin', 'manager', 'agent']);
select app.apply_tenant_policies('tasks', array['owner', 'admin', 'manager', 'agent']);

/*
 * Notifications: a user reads and marks-read only their own; writes otherwise
 * come from service role (the worker/media plane creating them). No client
 * insert policy — a user should not be able to fabricate a notification.
 */
alter table notifications enable row level security;
alter table notifications force  row level security;

create policy notifications_select on notifications for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    and (user_id = app.current_user_id() or user_id is null)
  );

create policy notifications_mark_read on notifications for update to authenticated
  using (tenant_id = app.current_tenant_id() and user_id = app.current_user_id())
  with check (tenant_id = app.current_tenant_id() and user_id = app.current_user_id());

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
