-- 0016_analytics_meetings
--
-- Meetings, AI insights, and the analytics rollup table.

-- ---------------------------------------------------------------------------
-- Meetings
-- ---------------------------------------------------------------------------

/*
 * The `book_meeting` tool (packages/core/src/conversation/tools.ts) has
 * existed since Phase 3, recording an AI's INTENT to schedule a demo — but
 * nothing has persisted that as a real, queryable meeting until now. This
 * table is that record. `provider` and `external_event_id` are nullable
 * specifically because a booked meeting exists the moment the AI and
 * customer agree on it, independent of whether it later syncs to a real
 * calendar — see the honest gap in docs/PHASE-7-SUMMARY.md: Google OAuth
 * wiring is not implemented, so every meeting today is `provider = null`
 * until that lands.
 */
create table meetings (
  id              uuid primary key default extensions.gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,

  lead_id         uuid references leads(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete set null,

  title           text not null check (length(trim(title)) between 1 and 300),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null check (ends_at > starts_at),

  provider        text,              -- 'google' | 'outlook' | null (unsynced)
  external_event_id text,
  meeting_url     text,
  attendees       jsonb not null default '[]'::jsonb,

  status          text not null default 'scheduled'
                    check (status in ('scheduled', 'confirmed', 'rescheduled', 'cancelled', 'completed', 'no_show')),
  reminder_sent_at timestamptz,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index meetings_tenant_idx on meetings(tenant_id, starts_at);
create index meetings_lead_idx on meetings(tenant_id, lead_id);

create trigger meetings_touch
  before update on meetings
  for each row execute function app.touch_updated_at();

create trigger meetings_freeze_tenant
  before update on meetings
  for each row execute function app.freeze_tenant_id();

/*
 * Calendar provider connection, one per tenant per provider.
 *
 * `secret_ref` is a vault reference, never a raw OAuth token — same rule as
 * `channels.secret_ref` (architecture doc §7). No adapter populates this yet;
 * the table exists so the settings screen (49) and the eventual OAuth
 * callback have somewhere to write to without a schema migration blocking
 * that later work.
 */
create table calendar_connections (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  provider      text not null check (provider in ('google', 'outlook')),
  secret_ref    text,
  connected_by  uuid references user_profiles(id) on delete set null,
  connected_at  timestamptz,
  status        text not null default 'disconnected'
                  check (status in ('disconnected', 'connected', 'error')),
  error_message text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  unique (tenant_id, provider)
);

create trigger calendar_connections_touch
  before update on calendar_connections
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- AI insights
-- ---------------------------------------------------------------------------

/*
 * Output of the learning loop (brief §7.15): analysis of why sales
 * succeeded/failed, common objections, best-performing responses — surfaced
 * as a suggestion, never applied automatically. `suggested_prompt_version_id`
 * points at a DRAFT prompt version (authored_by = 'ai_learning_loop', per
 * migration 0009) that a human must separately publish via
 * `app.publish_prompt_version` — this table records the suggestion and its
 * review state, it does not itself change what any AI employee says.
 */
create table ai_insights (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,

  kind          text not null check (kind in (
                  'objection_trend', 'best_call_time', 'prompt_suggestion',
                  'lost_reason', 'top_performing_response', 'campaign_recommendation'
                )),
  title         text not null,
  body          text,
  evidence      jsonb not null default '{}'::jsonb,
  confidence    numeric(4,3) check (confidence between 0 and 1),

  status        text not null default 'new'
                  check (status in ('new', 'accepted', 'dismissed', 'applied')),
  suggested_prompt_version_id uuid references prompt_versions(id) on delete set null,

  reviewed_by   uuid references user_profiles(id) on delete set null,
  reviewed_at   timestamptz,

  created_at    timestamptz not null default now()
);

create index ai_insights_tenant_idx on ai_insights(tenant_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- A/B tests
-- ---------------------------------------------------------------------------

/*
 * Compares two prompt versions across a campaign's traffic. Deliberately
 * simple (two variants, 50/50 split, one metric) rather than a general
 * experimentation platform — Phase 0 flagged that pilot tenants will not
 * have volume for anything more sophisticated, and a lightweight version
 * that is actually usable beats an elaborate one nobody has enough leads to
 * run meaningfully.
 */
create table prompt_ab_tests (
  id               uuid primary key default extensions.gen_random_uuid(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  employee_id      uuid not null references ai_employees(id) on delete cascade,
  campaign_id      uuid references campaigns(id) on delete set null,

  name             text not null,
  variant_a_version_id uuid not null references prompt_versions(id) on delete cascade,
  variant_b_version_id uuid not null references prompt_versions(id) on delete cascade,

  status           text not null default 'running'
                     check (status in ('running', 'completed', 'stopped')),
  winner           text check (winner in ('a', 'b', 'inconclusive')),

  started_at       timestamptz not null default now(),
  ended_at         timestamptz,

  created_at       timestamptz not null default now()
);

create index prompt_ab_tests_tenant_idx on prompt_ab_tests(tenant_id, status);

/*
 * Which variant a given conversation was assigned to — the join table that
 * makes "how did variant A perform" an actual query rather than something
 * inferred after the fact from which prompt_version_id a conversation used
 * (which would break the moment a conversation's employee has its live
 * version changed mid-test).
 */
create table prompt_ab_assignments (
  tenant_id       uuid not null references tenants(id) on delete cascade,
  test_id         uuid not null references prompt_ab_tests(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  variant         text not null check (variant in ('a', 'b')),

  primary key (test_id, conversation_id)
);

create index prompt_ab_assignments_test_idx on prompt_ab_assignments(test_id, variant);

-- ---------------------------------------------------------------------------
-- Analytics rollup
-- ---------------------------------------------------------------------------

/*
 * Daily aggregates the analytics screens read from, so a dashboard never
 * scans `conversations`/`messages`/`calls`/`deals` directly — the same
 * reasoning as `usage_daily` (migration 0011). One row per tenant per day per
 * dimension value, so "calls by employee" and "calls by campaign" are both
 * just a filtered read of the same table rather than separate rollup tables
 * per dimension.
 */
create table analytics_daily (
  tenant_id    uuid not null references tenants(id) on delete cascade,
  day          date not null,

  -- 'overall' | 'employee' | 'campaign' | 'product' | 'source'
  dimension    text not null,
  -- The employee/campaign/product id, or the lead-source string, or 'all'
  -- for the tenant-wide overall row.
  dimension_id text not null,

  calls               int not null default 0,
  calls_connected     int not null default 0,
  call_duration_secs  int not null default 0,
  whatsapp_sent       int not null default 0,
  emails_sent         int not null default 0,
  meetings_booked     int not null default 0,
  deals_won           int not null default 0,
  deals_won_value     numeric(14,2) not null default 0,
  deals_lost          int not null default 0,
  conversations_total int not null default 0,
  conversations_grounded int not null default 0,

  primary key (tenant_id, day, dimension, dimension_id)
);

create index analytics_daily_lookup_idx on analytics_daily(tenant_id, dimension, day desc);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

select app.apply_tenant_policies('meetings', array['owner', 'admin', 'manager', 'agent']);
select app.apply_tenant_policies('calendar_connections', array['owner', 'admin']);
select app.apply_tenant_policies('prompt_ab_tests', array['owner', 'admin', 'manager']);

alter table prompt_ab_assignments enable row level security;
alter table prompt_ab_assignments force  row level security;

create policy prompt_ab_assignments_select on prompt_ab_assignments for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );
-- No client write policy — assignments are made by the conversation engine
-- (service role) when a conversation starts under an active test.

/*
 * ai_insights: read is normal; the review action (accept/dismiss) is the only
 * client write, and it may only ever touch status/reviewed_by/reviewed_at —
 * a client cannot edit the insight's own content, which would let a user
 * fabricate what "the AI learned."
 */
alter table ai_insights enable row level security;
alter table ai_insights force  row level security;

create policy ai_insights_select on ai_insights for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy ai_insights_review on ai_insights for update to authenticated
  using (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager')
  )
  with check (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager')
  );

create or replace function app.protect_insight_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_platform_admin() and not app.is_impersonating() then
    return new;
  end if;

  if new.kind is distinct from old.kind
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.evidence is distinct from old.evidence
     or new.confidence is distinct from old.confidence then
    raise exception 'Insight content cannot be edited, only reviewed.'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end;
$$;

create trigger ai_insights_protect_content
  before update on ai_insights
  for each row execute function app.protect_insight_content();

alter table analytics_daily enable row level security;
alter table analytics_daily force  row level security;

create policy analytics_daily_select on analytics_daily for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );
-- Written only by the rollup worker job (service role); no client write policy.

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
