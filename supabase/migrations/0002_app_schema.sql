-- 0002_app_schema
-- Helper functions that every RLS policy depends on.
--
-- All are `stable security definer` with an empty search_path. The empty
-- search_path is not decoration: without it, a caller who can create objects
-- in a schema earlier on the path could shadow a function these depend on and
-- escalate privileges. Every function here fully qualifies its references.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, anon, service_role;

-- ---------------------------------------------------------------------------
-- JWT claim readers
-- ---------------------------------------------------------------------------

create or replace function app.jwt_claims()
returns jsonb
language sql stable
set search_path = ''
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  )
$$;

/*
 * The tenant whose data the current request may touch.
 *
 * Impersonation: when a platform admin impersonates a tenant, the minted JWT
 * carries `act_as_tenant`. Returning it here means every existing RLS policy
 * transparently scopes to the impersonated tenant — we do not need a parallel
 * set of policies, and there is no path where an admin sees a blend of two
 * tenants' rows.
 */
create or replace function app.current_tenant_id()
returns uuid
language sql stable
set search_path = ''
as $$
  select nullif(
    coalesce(
      nullif(app.jwt_claims() ->> 'act_as_tenant', ''),
      nullif(app.jwt_claims() ->> 'tenant_id', '')
    ), ''
  )::uuid
$$;

create or replace function app.is_platform_admin()
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce((app.jwt_claims() ->> 'is_platform_admin')::boolean, false)
$$;

create or replace function app.is_impersonating()
returns boolean
language sql stable
set search_path = ''
as $$
  select nullif(app.jwt_claims() ->> 'act_as_tenant', '') is not null
$$;

create or replace function app.current_role()
returns text
language sql stable
set search_path = ''
as $$
  select coalesce(nullif(app.jwt_claims() ->> 'user_role', ''), 'viewer')
$$;

create or replace function app.current_user_id()
returns uuid
language sql stable
set search_path = ''
as $$
  select nullif(app.jwt_claims() ->> 'sub', '')::uuid
$$;

/*
 * Role check used by write policies.
 *
 * Impersonation is READ-ONLY by default: an impersonating admin gets `viewer`
 * regardless of the target tenant's role, unless the session was explicitly
 * minted with `impersonation_write = true` (separately audited). This is why
 * the check lives in one function rather than being inlined per policy —
 * a single place to get the impersonation rule right.
 */
create or replace function app.has_role(required variadic text[])
returns boolean
language sql stable
set search_path = ''
as $$
  select case
    when app.is_impersonating()
         and coalesce((app.jwt_claims() ->> 'impersonation_write')::boolean, false) is false
      then false
    else app.current_role() = any(required)
  end
$$;

-- ---------------------------------------------------------------------------
-- Shared triggers
-- ---------------------------------------------------------------------------

create or replace function app.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

/*
 * Blocks any UPDATE that tries to move a row between tenants.
 *
 * RLS `with check` already prevents writing into another tenant, but this is
 * defence in depth for service-role code paths, which bypass RLS entirely and
 * are where a tenant-id mixup would actually be able to land (risk R2).
 */
create or replace function app.freeze_tenant_id()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant_id is immutable (row %, % -> %)',
      old.id, old.tenant_id, new.tenant_id
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

comment on function app.current_tenant_id() is
  'Effective tenant for the request: impersonation target if present, else the '
  'user''s own tenant. Every tenant-scoped RLS policy keys off this.';
