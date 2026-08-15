-- 0005_auth_hooks_rpc
-- Auth claims hook, tenant provisioning, and platform-admin operations.

-- ---------------------------------------------------------------------------
-- Custom access token hook
-- ---------------------------------------------------------------------------

/*
 * Injects tenant_id, user_role and is_platform_admin into every JWT.
 *
 * This is the mechanism the entire RLS layer depends on: without these claims,
 * app.current_tenant_id() returns null and every tenant-scoped policy denies
 * access. Configure in supabase/config.toml:
 *
 *   [auth.hook.custom_access_token]
 *   enabled = true
 *   uri = "pg-functions://postgres/app/custom_access_token_hook"
 *
 * Note it does NOT set act_as_tenant — impersonation tokens are minted
 * separately (see app.start_impersonation) so an ordinary login can never
 * carry an impersonation claim.
 */
create or replace function app.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  claims  jsonb;
  profile record;
begin
  select tenant_id, role, is_platform_admin
    into profile
  from public.user_profiles
  where id = (event ->> 'user_id')::uuid;

  claims := coalesce(event -> 'claims', '{}'::jsonb);

  if profile.tenant_id is not null then
    claims := jsonb_set(claims, '{tenant_id}', to_jsonb(profile.tenant_id::text));
    claims := jsonb_set(claims, '{user_role}', to_jsonb(profile.role::text));
    claims := jsonb_set(claims, '{is_platform_admin}',
                        to_jsonb(coalesce(profile.is_platform_admin, false)));
  else
    -- User exists in auth but has no profile yet (mid-signup). Emit explicit
    -- nulls so policies deny rather than inheriting a stale claim.
    claims := jsonb_set(claims, '{tenant_id}', 'null'::jsonb);
    claims := jsonb_set(claims, '{user_role}', '"viewer"'::jsonb);
    claims := jsonb_set(claims, '{is_platform_admin}', 'false'::jsonb);
  end if;

  return jsonb_set(event, '{claims}', claims);
end;
$$;

grant execute on function app.custom_access_token_hook(jsonb) to supabase_auth_admin;
revoke execute on function app.custom_access_token_hook(jsonb) from authenticated, anon, public;

grant select on table public.user_profiles to supabase_auth_admin;

create policy user_profiles_auth_admin_read on public.user_profiles
  for select to supabase_auth_admin using (true);

-- ---------------------------------------------------------------------------
-- Signup: provision tenant + owner
-- ---------------------------------------------------------------------------

create or replace function app.slugify(input text)
returns text
language sql immutable
set search_path = ''
as $$
  select trim(both '-' from
    regexp_replace(lower(coalesce(input, '')), '[^a-z0-9]+', '-', 'g'))
$$;

/*
 * Creates a tenant and its first owner in one transaction.
 *
 * Called from a server action immediately after auth signup. security definer
 * because the caller has no profile yet — and therefore no tenant claim — so
 * RLS would deny both inserts.
 *
 * Guards: the caller may only provision for their own auth uid, and only if
 * they don't already have a profile. Without those two checks, security
 * definer here would let any authenticated user create unlimited tenants or
 * attach a profile to someone else's uid.
 */
create or replace function app.provision_tenant(
  p_company_name text,
  p_industry     text,
  p_full_name    text default null,
  p_country      char(2) default 'IN',
  p_currency     char(3) default 'INR',
  p_timezone     text default 'Asia/Kolkata'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id   uuid := auth.uid();
  v_email     text;
  v_tenant_id uuid;
  v_slug      text;
  v_suffix    int := 0;
  v_is_admin  boolean := false;
begin
  if v_user_id is null then
    raise exception 'You must be signed in to create a workspace.'
      using errcode = 'insufficient_privilege';
  end if;

  if exists (select 1 from public.user_profiles where id = v_user_id) then
    raise exception 'This account already belongs to a workspace.'
      using errcode = 'unique_violation';
  end if;

  if length(trim(coalesce(p_company_name, ''))) < 2 then
    raise exception 'Enter your company name.' using errcode = 'check_violation';
  end if;

  select email into v_email from auth.users where id = v_user_id;

  -- Unique slug: append -2, -3 … on collision.
  v_slug := app.slugify(p_company_name);
  if v_slug is null or length(v_slug) < 2 then
    v_slug := 'workspace';
  end if;
  v_slug := left(v_slug, 40);

  while exists (select 1 from public.tenants where slug = v_slug) loop
    v_suffix := v_suffix + 1;
    v_slug := left(app.slugify(p_company_name), 40) || '-' || v_suffix::text;
  end loop;

  insert into public.tenants (name, slug, industry, country, currency, timezone, status)
  values (trim(p_company_name), v_slug, p_industry, p_country, p_currency, p_timezone, 'trial')
  returning id into v_tenant_id;

  -- Bootstrap: emails listed in PLATFORM_ADMIN_EMAILS become platform admins.
  -- Stored in a settings table rather than read from env, since Postgres has
  -- no access to the app's environment.
  select exists (
    select 1 from app.platform_admin_emails where email = v_email
  ) into v_is_admin;

  insert into public.user_profiles (id, tenant_id, email, full_name, role, is_platform_admin)
  values (v_user_id, v_tenant_id, v_email, nullif(trim(coalesce(p_full_name, '')), ''),
          'owner', v_is_admin);

  insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id)
  values (v_tenant_id, v_user_id, 'tenant.created', 'tenant', v_tenant_id);

  return v_tenant_id;
end;
$$;

create table app.platform_admin_emails (
  email      extensions.citext primary key,
  created_at timestamptz not null default now()
);
revoke all on app.platform_admin_emails from authenticated, anon;

grant execute on function app.provision_tenant(text, text, text, char, char, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Impersonation
-- ---------------------------------------------------------------------------

create table impersonation_sessions (
  id             uuid primary key default extensions.gen_random_uuid(),
  admin_user_id  uuid not null references user_profiles(id) on delete cascade,
  tenant_id      uuid not null references tenants(id) on delete cascade,
  reason         text not null check (length(trim(reason)) >= 10),
  write_enabled  boolean not null default false,
  started_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  ended_at       timestamptz,
  ip_address     inet
);

create index impersonation_active_idx on impersonation_sessions(admin_user_id, expires_at)
  where ended_at is null;

alter table impersonation_sessions enable row level security;
alter table impersonation_sessions force  row level security;

-- Tenants can see who impersonated them and why. This is a deliberate
-- transparency property, not an oversight.
create policy impersonation_select on impersonation_sessions for select to authenticated
  using (
    (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'))
    or (app.is_platform_admin() and not app.is_impersonating())
  );

/*
 * Opens an impersonation session.
 *
 * The audit row is written BEFORE the session is usable, so a crash between
 * the two leaves evidence of the attempt rather than an untracked session.
 * Sessions are read-only unless write access is explicitly requested, and are
 * capped at 15 minutes.
 */
create or replace function app.start_impersonation(
  p_tenant_id     uuid,
  p_reason        text,
  p_write_enabled boolean default false
)
returns table (session_id uuid, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := auth.uid();
  v_session_id uuid;
  v_expires timestamptz;
begin
  if not app.is_platform_admin() or app.is_impersonating() then
    raise exception 'Not permitted.' using errcode = 'insufficient_privilege';
  end if;

  if length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Give a reason of at least 10 characters for this access.'
      using errcode = 'check_violation';
  end if;

  if not exists (select 1 from public.tenants where id = p_tenant_id and deleted_at is null) then
    raise exception 'That workspace does not exist.' using errcode = 'no_data_found';
  end if;

  v_expires := now() + interval '15 minutes';

  insert into public.audit_logs
    (tenant_id, actor_user_id, impersonator_user_id, action, resource_type,
     resource_id, reason, after_state)
  values
    (p_tenant_id, v_admin, v_admin, 'impersonation.start', 'tenant', p_tenant_id,
     trim(p_reason), jsonb_build_object('write_enabled', p_write_enabled));

  insert into public.impersonation_sessions
    (admin_user_id, tenant_id, reason, write_enabled, expires_at)
  values (v_admin, p_tenant_id, trim(p_reason), p_write_enabled, v_expires)
  returning id into v_session_id;

  return query select v_session_id, v_expires;
end;
$$;

create or replace function app.end_impersonation(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session record;
begin
  select * into v_session
  from public.impersonation_sessions
  where id = p_session_id and admin_user_id = auth.uid() and ended_at is null;

  if not found then
    return;  -- Idempotent: ending an already-ended session is not an error.
  end if;

  update public.impersonation_sessions set ended_at = now() where id = p_session_id;

  insert into public.audit_logs
    (tenant_id, actor_user_id, impersonator_user_id, action, resource_type, resource_id, reason)
  values
    (v_session.tenant_id, auth.uid(), auth.uid(), 'impersonation.end', 'tenant',
     v_session.tenant_id, 'Session ended');
end;
$$;

grant execute on function app.start_impersonation(uuid, text, boolean) to authenticated;
grant execute on function app.end_impersonation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Platform admin: tenant status
-- ---------------------------------------------------------------------------

create or replace function app.set_tenant_status(
  p_tenant_id uuid,
  p_status    tenant_status,
  p_reason    text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
begin
  if not app.is_platform_admin() or app.is_impersonating() then
    raise exception 'Not permitted.' using errcode = 'insufficient_privilege';
  end if;

  if p_status = 'suspended' and length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Give a reason of at least 10 characters when suspending an account.'
      using errcode = 'check_violation';
  end if;

  select to_jsonb(t) into v_before from public.tenants t where id = p_tenant_id;
  if v_before is null then
    raise exception 'That workspace does not exist.' using errcode = 'no_data_found';
  end if;

  update public.tenants
  set status           = p_status,
      suspended_at     = case when p_status = 'suspended' then now() end,
      suspended_reason = case when p_status = 'suspended' then trim(p_reason) end
  where id = p_tenant_id;

  insert into public.audit_logs
    (tenant_id, actor_user_id, action, resource_type, resource_id, reason,
     before_state, after_state)
  values
    (p_tenant_id, auth.uid(),
     case p_status when 'suspended' then 'tenant.suspend' else 'tenant.activate' end,
     'tenant', p_tenant_id, trim(coalesce(p_reason, 'Status change')),
     jsonb_build_object('status', v_before -> 'status'),
     jsonb_build_object('status', to_jsonb(p_status::text)));
end;
$$;

grant execute on function app.set_tenant_status(uuid, tenant_status, text) to authenticated;
