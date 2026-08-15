-- app.provision_tenant (0005/0019) is unreachable via supabase.rpc(): PostgREST
-- only exposes the schemas listed in supabase/config.toml (public,
-- graphql_public), never app — every signup call fails with PGRST202
-- ("Could not find the function public.provision_tenant..."). Exposing the
-- whole `app` schema would also surface internal tables like
-- app.platform_admin_emails to the API, so instead add a thin public wrapper
-- with the same signature that PostgREST can find and route to the real
-- security-definer function.

create or replace function public.provision_tenant(
  p_company_name text,
  p_industry     text,
  p_full_name    text default null,
  p_country      char(2) default 'IN',
  p_currency     char(3) default 'INR',
  p_timezone     text default 'Asia/Kolkata',
  p_plan_slug    text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select app.provision_tenant(
    p_company_name, p_industry, p_full_name, p_country, p_currency, p_timezone, p_plan_slug
  );
$$;

grant execute on function public.provision_tenant(text, text, text, char, char, text, text)
  to authenticated;
