-- 0009_products_employees
--
-- Products, AI employees, and versioned prompts.

create table products (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,

  name          text not null check (length(trim(name)) between 1 and 200),
  description   text,
  features      jsonb not null default '[]'::jsonb,

  -- {plans:[{name,price,interval,features[]}], discounts:[], trial_days}
  pricing       jsonb not null default '{}'::jsonb,
  currency      char(3),

  media         jsonb not null default '[]'::jsonb,
  competitors   jsonb not null default '[]'::jsonb,

  -- [{objection, response}] — the tenant's own answers, not the model's.
  objections    jsonb not null default '[]'::jsonb,

  refund_policy text,
  trial_details text,
  signup_url    text,
  payment_url   text,
  demo_url      text,

  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create index products_tenant_idx on products(tenant_id, is_active)
  where deleted_at is null;

create trigger products_touch
  before update on products
  for each row execute function app.touch_updated_at();

create trigger products_freeze_tenant
  before update on products
  for each row execute function app.freeze_tenant_id();

-- Deferred FKs from 0008, now that products exists.
alter table kb_documents
  add constraint kb_documents_product_fk
  foreign key (product_id) references products(id) on delete set null;

alter table kb_faqs
  add constraint kb_faqs_product_fk
  foreign key (product_id) references products(id) on delete set null;

-- ---------------------------------------------------------------------------
-- AI employees
-- ---------------------------------------------------------------------------

create type employee_status as enum ('draft', 'active', 'paused', 'archived');

create table ai_employees (
  id             uuid primary key default extensions.gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,

  name           text not null check (length(trim(name)) between 1 and 80),
  avatar_url     text,
  department     text,
  status         employee_status not null default 'draft',

  languages      text[] not null default array['en'],
  voice_id       text,
  voice_provider text,

  -- {tone, pace, formality} — see packages/config personality options.
  personality    jsonb not null default '{}'::jsonb,
  working_hours  jsonb not null default '{}'::jsonb,
  channels       channel_kind[] not null default array['whatsapp']::channel_kind[],

  -- Points at the version currently serving traffic. Rollback is repointing
  -- this column, which is why it is a pointer rather than a flag on each
  -- version row — two rows can never both claim to be live.
  active_prompt_version_id uuid,

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

create index ai_employees_tenant_idx on ai_employees(tenant_id, status)
  where deleted_at is null;

create trigger ai_employees_touch
  before update on ai_employees
  for each row execute function app.touch_updated_at();

create trigger ai_employees_freeze_tenant
  before update on ai_employees
  for each row execute function app.freeze_tenant_id();

create table employee_products (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references ai_employees(id) on delete cascade,
  product_id  uuid not null references products(id) on delete cascade,
  primary key (employee_id, product_id)
);

create index employee_products_tenant_idx on employee_products(tenant_id);

-- ---------------------------------------------------------------------------
-- Prompt versions
-- ---------------------------------------------------------------------------

create table prompt_versions (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  employee_id   uuid not null references ai_employees(id) on delete cascade,

  version       int  not null,
  system_prompt text not null,
  greeting      text,

  objection_playbook jsonb not null default '{}'::jsonb,

  -- {only_answer_from_kb, escalate_above_intent, never_quote_unlisted_prices}
  guardrails    jsonb not null default '{}'::jsonb,

  change_note   text,

  /*
   * 'ai_learning_loop' rows are SUGGESTIONS, never live.
   *
   * The brief requires human approval before any prompt change reaches
   * production. `publish_prompt_version` enforces that; this column records
   * which changes originated with the model so a reviewer can weight them
   * accordingly.
   */
  authored_by   text not null default 'human'
                  check (authored_by in ('human', 'ai_generated', 'ai_learning_loop')),

  approved_by   uuid references user_profiles(id) on delete set null,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),

  unique (employee_id, version)
);

create index prompt_versions_employee_idx
  on prompt_versions(employee_id, version desc);

alter table ai_employees
  add constraint ai_employees_active_prompt_fk
  foreign key (active_prompt_version_id)
  references prompt_versions(id) on delete set null;

-- Version numbers are assigned server-side; a client-supplied number would
-- race under concurrent edits.
create or replace function app.next_prompt_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.version is null or new.version = 0 then
    select coalesce(max(version), 0) + 1 into new.version
    from public.prompt_versions
    where employee_id = new.employee_id;
  end if;
  return new;
end;
$$;

create trigger prompt_versions_autonumber
  before insert on prompt_versions
  for each row execute function app.next_prompt_version();

/*
 * Publishing a prompt version — the human-approval gate.
 *
 * This is the only way `active_prompt_version_id` moves. It stamps the
 * approver and audits the change, so "who put this wording live" always has an
 * answer. Both publishing and rolling back go through here; a rollback is just
 * a publish of an older version, and it deserves the same trail.
 */
create or replace function app.publish_prompt_version(
  p_version_id uuid,
  p_note       text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version  record;
  v_previous uuid;
begin
  select * into v_version from public.prompt_versions where id = p_version_id;

  if not found then
    raise exception 'That version does not exist.' using errcode = 'no_data_found';
  end if;

  if not (
    v_version.tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager')
  ) then
    raise exception 'You do not have permission to publish prompt changes.'
      using errcode = 'insufficient_privilege';
  end if;

  select active_prompt_version_id into v_previous
  from public.ai_employees where id = v_version.employee_id;

  update public.prompt_versions
  set approved_by = app.current_user_id(),
      approved_at = now()
  where id = p_version_id;

  update public.ai_employees
  set active_prompt_version_id = p_version_id
  where id = v_version.employee_id;

  insert into public.audit_logs
    (tenant_id, actor_user_id, action, resource_type, resource_id, reason,
     before_state, after_state)
  values
    (v_version.tenant_id, app.current_user_id(),
     case when v_previous is not null
            and v_version.version < (
              select version from public.prompt_versions where id = v_previous
            )
       then 'prompt.rolled_back' else 'prompt.published' end,
     'ai_employee', v_version.employee_id, p_note,
     jsonb_build_object('version_id', v_previous),
     jsonb_build_object('version_id', p_version_id, 'version', v_version.version,
                        'authored_by', v_version.authored_by));
end;
$$;

grant execute on function app.publish_prompt_version(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Sandbox conversations
-- ---------------------------------------------------------------------------

/*
 * Sandbox test transcripts.
 *
 * Deliberately separate from the `conversations` table that arrives in Phase 3.
 * Sandbox runs contact nobody, cost nothing real, and must never appear in
 * analytics, billing, or a lead's timeline. Keeping them in their own table
 * means that separation cannot be lost to a forgotten `where is_sandbox`.
 */
create table sandbox_sessions (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  employee_id   uuid not null references ai_employees(id) on delete cascade,
  channel       channel_kind not null default 'whatsapp',

  -- [{role, content, grounded, similarity, retrieved_chunk_ids, latency_ms}]
  transcript    jsonb not null default '[]'::jsonb,

  -- Share of AI turns that cleared the confidence threshold. The headline
  -- number a customer should look at before going live.
  grounding_rate numeric(4,3),

  created_by    uuid references user_profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index sandbox_sessions_tenant_idx
  on sandbox_sessions(tenant_id, created_at desc);

create trigger sandbox_sessions_touch
  before update on sandbox_sessions
  for each row execute function app.touch_updated_at();
