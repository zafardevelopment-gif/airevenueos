-- app.platform_admin_emails (0005_auth_hooks_rpc.sql) has no INSERT path: it's
-- revoked from authenticated/anon, and the `app` schema isn't exposed over
-- PostgREST, so there was no way to bootstrap the first platform admin. This
-- adds a security-definer function, callable only via service-role (the
-- default-revoked EXECUTE plus an explicit grant below), for seed scripts to
-- add an email to the allowlist ahead of that user's signup.

create or replace function public.seed_platform_admin_email(p_email extensions.citext)
returns void
language plpgsql
security definer
set search_path = public, app, extensions
as $$
begin
  insert into app.platform_admin_emails (email) values (p_email)
  on conflict (email) do nothing;
end;
$$;

revoke all on function public.seed_platform_admin_email(extensions.citext) from public, authenticated, anon;
grant execute on function public.seed_platform_admin_email(extensions.citext) to service_role;
