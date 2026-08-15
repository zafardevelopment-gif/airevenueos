-- 0004_rls_core
-- Row Level Security for the tenancy tables.
--
-- Policy conventions used throughout this codebase:
--
--  * `enable` + `force` row level security. `force` matters because without it
--    the table owner bypasses policies, and migrations run as owner.
--
--  * Every write policy carries BOTH `using` and `with check`. A policy with
--    only `using` lets a user write rows *into another tenant* — it filters
--    which rows you may modify but not what you may set them to. That is the
--    classic silent RLS hole.
--
--  * Platform-admin cross-tenant access is granted per-table where the Super
--    Admin portal genuinely needs it, never as a blanket `or is_platform_admin()`
--    on every table. A blanket grant turns one JWT-forging bug into total
--    compromise; a per-table grant limits the blast radius to listed tables.

-- ---------------------------------------------------------------------------
-- tenants
-- ---------------------------------------------------------------------------

alter table tenants enable row level security;
alter table tenants force  row level security;

create policy tenants_select on tenants for select to authenticated
  using (
    id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
    -- Resellers see their own sub-tenants.
    or parent_tenant_id = app.current_tenant_id()
  );

-- Tenant self-service updates. Status/suspension are NOT settable here; those
-- move only through platform-admin RPCs so a tenant cannot un-suspend itself.
create policy tenants_update on tenants for update to authenticated
  using      (id = app.current_tenant_id() and app.has_role('owner', 'admin'))
  with check (id = app.current_tenant_id() and app.has_role('owner', 'admin'));

create policy tenants_admin_all on tenants for all to authenticated
  using      (app.is_platform_admin() and not app.is_impersonating())
  with check (app.is_platform_admin() and not app.is_impersonating());

/*
 * A tenant may not change its own status or suspension fields.
 *
 * RLS grants row access but cannot restrict *columns*, so this is a trigger.
 * Platform admins bypass it via the service-role RPC in 0005.
 */
create or replace function app.protect_tenant_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_platform_admin() and not app.is_impersonating() then
    return new;
  end if;

  if new.status is distinct from old.status
     or new.suspended_at is distinct from old.suspended_at
     or new.parent_tenant_id is distinct from old.parent_tenant_id then
    raise exception 'Account status can only be changed by platform support.'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end;
$$;

create trigger tenants_protect_status
  before update on tenants
  for each row execute function app.protect_tenant_status();

-- ---------------------------------------------------------------------------
-- user_profiles
-- ---------------------------------------------------------------------------

alter table user_profiles enable row level security;
alter table user_profiles force  row level security;

create policy user_profiles_select on user_profiles for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- Anyone may edit their own profile (name, avatar) — but not their own role.
create policy user_profiles_self_update on user_profiles for update to authenticated
  using      (id = app.current_user_id())
  with check (id = app.current_user_id());

create policy user_profiles_admin_write on user_profiles for all to authenticated
  using      (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'))
  with check (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'));

/*
 * Privilege-escalation guard.
 *
 * Without this, the self-update policy above would let any user set their own
 * role to 'owner'. RLS cannot express "these columns but not those", so the
 * column-level rule is a trigger.
 */
create or replace function app.protect_role_escalation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role is distinct from old.role
     or new.is_platform_admin is distinct from old.is_platform_admin
     or new.tenant_id is distinct from old.tenant_id then

    if not app.has_role('owner', 'admin')
       and not (app.is_platform_admin() and not app.is_impersonating()) then
      raise exception 'You do not have permission to change roles.'
        using errcode = 'insufficient_privilege';
    end if;

    -- Only an existing platform admin may mint another one, and never while
    -- impersonating a tenant.
    if new.is_platform_admin is distinct from old.is_platform_admin
       and not (app.is_platform_admin() and not app.is_impersonating()) then
      raise exception 'Platform admin access cannot be granted from the tenant app.'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return new;
end;
$$;

create trigger user_profiles_protect_role
  before update on user_profiles
  for each row execute function app.protect_role_escalation();

-- ---------------------------------------------------------------------------
-- tenant_invitations
-- ---------------------------------------------------------------------------

alter table tenant_invitations enable row level security;
alter table tenant_invitations force  row level security;

create policy invitations_select on tenant_invitations for select to authenticated
  using (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'));

create policy invitations_write on tenant_invitations for all to authenticated
  using      (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'))
  with check (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'));

-- ---------------------------------------------------------------------------
-- feature_flags  (read-only to tenants; platform admins manage rollout)
-- ---------------------------------------------------------------------------

alter table feature_flags enable row level security;
alter table feature_flags force  row level security;

create policy feature_flags_select on feature_flags for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy feature_flags_admin on feature_flags for all to authenticated
  using      (app.is_platform_admin() and not app.is_impersonating())
  with check (app.is_platform_admin() and not app.is_impersonating());

-- ---------------------------------------------------------------------------
-- audit_logs  (append-only, and not even append from the client)
-- ---------------------------------------------------------------------------

alter table audit_logs enable row level security;
alter table audit_logs force  row level security;

create policy audit_logs_select on audit_logs for select to authenticated
  using (
    (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'))
    or (app.is_platform_admin() and not app.is_impersonating())
  );

/*
 * Deliberately NO insert / update / delete policy.
 *
 * Under RLS, an operation with no permissive policy is denied. Audit rows are
 * written exclusively by service-role code (which bypasses RLS), so the trail
 * cannot be forged or erased by any client — including a tenant owner and
 * including a platform admin using the normal app. That is the property that
 * makes the log worth having.
 */

comment on table audit_logs is
  'Append-only via service role. No client-facing INSERT/UPDATE/DELETE policy '
  'exists, so the trail cannot be altered through the API by any role.';
