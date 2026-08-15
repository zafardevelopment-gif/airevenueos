-- 0003_tenancy
-- Tenants, users, invitations, feature flags, audit log.

create type tenant_status as enum ('trial', 'active', 'suspended', 'cancelled');
create type user_role     as enum ('owner', 'admin', 'manager', 'agent', 'viewer');

-- ---------------------------------------------------------------------------
-- tenants
-- ---------------------------------------------------------------------------

create table tenants (
  id               uuid primary key default extensions.gen_random_uuid(),
  parent_tenant_id uuid references tenants(id) on delete restrict,
  name             text not null check (length(trim(name)) between 1 and 200),
  slug             extensions.citext not null unique
                     check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  status           tenant_status not null default 'trial',
  industry         text not null,
  business_type    text,
  country          char(2) not null default 'IN',
  currency         char(3) not null default 'INR',
  timezone         text    not null default 'Asia/Kolkata',
  website_url      text,
  logo_url         text,
  business_hours   jsonb   not null default '{}'::jsonb,
  languages        text[]  not null default array['en'],
  onboarding_step  int     not null default 0 check (onboarding_step between 0 and 10),
  onboarded_at     timestamptz,
  brand            jsonb   not null default '{}'::jsonb,
  suspended_at     timestamptz,
  suspended_reason text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz
);

create index tenants_status_idx on tenants(status) where deleted_at is null;
create index tenants_parent_idx on tenants(parent_tenant_id) where parent_tenant_id is not null;

/*
 * Reseller hierarchy guard.
 *
 * A self-referencing FK permits both cycles and arbitrary depth. MVP allows
 * exactly one level (platform -> reseller -> sub-tenant), so this trigger
 * rejects self-reference, cycles, and grandchildren. Relaxing it later is a
 * deliberate migration, not an accident.
 */
create or replace function app.check_tenant_hierarchy()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  grandparent uuid;
begin
  if new.parent_tenant_id is null then
    return new;
  end if;

  if new.parent_tenant_id = new.id then
    raise exception 'A tenant cannot be its own parent'
      using errcode = 'check_violation';
  end if;

  select parent_tenant_id into grandparent
  from public.tenants where id = new.parent_tenant_id;

  if grandparent is not null then
    raise exception 'Tenant nesting is limited to one level (reseller -> sub-tenant)'
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create trigger tenants_hierarchy_check
  before insert or update of parent_tenant_id on tenants
  for each row execute function app.check_tenant_hierarchy();

create trigger tenants_touch
  before update on tenants
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- user_profiles  (1:1 with auth.users)
-- ---------------------------------------------------------------------------

create table user_profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  tenant_id         uuid not null references tenants(id) on delete cascade,
  email             extensions.citext not null,
  full_name         text,
  avatar_url        text,
  role              user_role not null default 'agent',
  is_platform_admin boolean not null default false,
  last_seen_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index user_profiles_tenant_idx on user_profiles(tenant_id);
create index user_profiles_email_idx  on user_profiles(email);

create trigger user_profiles_touch
  before update on user_profiles
  for each row execute function app.touch_updated_at();

/*
 * Every tenant must retain at least one owner.
 *
 * Without this, an owner can demote or remove themselves and lock the entire
 * tenant out of billing and team management — recoverable only by support.
 */
create or replace function app.protect_last_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  remaining int;
begin
  if tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner' then
    select count(*) into remaining
    from public.user_profiles
    where tenant_id = old.tenant_id and role = 'owner' and id <> old.id;

    if remaining = 0 then
      raise exception 'This is the last owner. Promote another member to owner first.'
        using errcode = 'check_violation';
    end if;
  end if;

  if tg_op = 'DELETE' and old.role = 'owner' then
    select count(*) into remaining
    from public.user_profiles
    where tenant_id = old.tenant_id and role = 'owner' and id <> old.id;

    if remaining = 0 then
      raise exception 'Cannot remove the last owner of a tenant.'
        using errcode = 'check_violation';
    end if;
  end if;

  return case tg_op when 'DELETE' then old else new end;
end;
$$;

create trigger user_profiles_protect_owner
  before update or delete on user_profiles
  for each row execute function app.protect_last_owner();

-- ---------------------------------------------------------------------------
-- tenant_invitations
-- ---------------------------------------------------------------------------

create table tenant_invitations (
  id          uuid primary key default extensions.gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  email       extensions.citext not null,
  role        user_role not null default 'agent',
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  accepted_at timestamptz,
  revoked_at  timestamptz,
  invited_by  uuid references user_profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- One live invite per email per tenant; re-inviting after accept/revoke is fine.
create unique index tenant_invitations_pending_idx
  on tenant_invitations(tenant_id, email)
  where accepted_at is null and revoked_at is null;

create index tenant_invitations_lookup_idx on tenant_invitations(token_hash)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- feature_flags
-- ---------------------------------------------------------------------------

create table feature_flags (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  flag       text not null,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, flag)
);

-- ---------------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------------

create table audit_logs (
  id                   bigserial primary key,
  tenant_id            uuid references tenants(id) on delete set null,
  actor_user_id        uuid references user_profiles(id) on delete set null,
  impersonator_user_id uuid references user_profiles(id) on delete set null,
  action               text not null,
  resource_type        text,
  resource_id          uuid,
  reason               text,
  ip_address           inet,
  user_agent           text,
  before_state         jsonb,
  after_state          jsonb,
  created_at           timestamptz not null default now()
);

create index audit_logs_tenant_idx on audit_logs(tenant_id, created_at desc);
create index audit_logs_action_idx on audit_logs(action, created_at desc);
create index audit_logs_actor_idx  on audit_logs(actor_user_id, created_at desc);

/*
 * Actions that are meaningless without a stated reason.
 *
 * Enforced in the database rather than the API because the audit trail is a
 * compliance artifact — it has to hold even if a future code path forgets.
 */
alter table audit_logs add constraint audit_reason_required
  check (
    action not in ('impersonation.start', 'data.export', 'data.delete', 'tenant.suspend')
    or (reason is not null and length(trim(reason)) >= 10)
  );

comment on constraint audit_reason_required on audit_logs is
  'Impersonation, data export/erasure and suspension require a reason of at '
  'least 10 characters. These are the actions a regulator or customer will ask '
  'about; "no reason given" is not an acceptable answer.';
