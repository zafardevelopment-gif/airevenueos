-- 0019_provision_with_plan
--
-- Phase 10: lets signup carry a chosen plan through to tenant provisioning,
-- so a new tenant starts with a real trial subscription (migration 0017)
-- instead of no subscription row at all — closing the "plan selection is
-- absent from signup" gap noted in docs/PHASE-10-SUMMARY.md.

-- Postgres treats a different parameter list as a new overload rather than a
-- replacement — drop the original 6-arg signature (migration 0005) first so
-- exactly one `provision_tenant` exists and a partial-named call can never
-- be ambiguous between the two.
drop function if exists app.provision_tenant(text, text, text, char, char, text);

/*
 * Same guards and behavior as the original (migration 0005), with one
 * addition: when `p_plan_slug` names an active plan, a trialing
 * subscription row is created in the same transaction as the tenant. An
 * unknown or omitted slug is not an error — provisioning must not fail just
 * because pricing changed or the caller passed nothing, so the tenant is
 * created either way and lands on no subscription (same as before this
 * migration), which the billing screen already renders honestly.
 */
create or replace function app.provision_tenant(
  p_company_name text,
  p_industry     text,
  p_full_name    text default null,
  p_country      char(2) default 'IN',
  p_currency     char(3) default 'INR',
  p_timezone     text default 'Asia/Kolkata',
  p_plan_slug    text default null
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
  v_plan_id   uuid;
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

  select exists (
    select 1 from app.platform_admin_emails where email = v_email
  ) into v_is_admin;

  insert into public.user_profiles (id, tenant_id, email, full_name, role, is_platform_admin)
  values (v_user_id, v_tenant_id, v_email, nullif(trim(coalesce(p_full_name, '')), ''),
          'owner', v_is_admin);

  insert into public.audit_logs (tenant_id, actor_user_id, action, resource_type, resource_id)
  values (v_tenant_id, v_user_id, 'tenant.created', 'tenant', v_tenant_id);

  if p_plan_slug is not null then
    select id into v_plan_id from public.plans where slug = p_plan_slug and is_active;

    if v_plan_id is not null then
      insert into public.subscriptions (tenant_id, plan_id)
      values (v_tenant_id, v_plan_id);
    end if;
  end if;

  return v_tenant_id;
end;
$$;

grant execute on function app.provision_tenant(text, text, text, char, char, text, text)
  to authenticated;
