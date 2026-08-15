-- 0006_rls_assertion
-- Turns "RLS is enabled everywhere" from a convention into a build-time guarantee.
--
-- This migration re-runs on every `db reset` and every CI migration dry-run.
-- Adding a table without enabling RLS fails the migration, so the omission is
-- caught at the point it is introduced rather than during a later audit — or
-- by a customer.

do $$
declare
  offending text[];
begin
  select array_agg(format('public.%I', c.relname) order by c.relname)
    into offending
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')                       -- tables + partitioned
    and c.relname not in ('schema_migrations')
    and not c.relrowsecurity;

  if offending is not null then
    raise exception
      E'Row Level Security is not enabled on:\n  %\n\n'
      'Every table in `public` is tenant data until proven otherwise. Add:\n'
      '  alter table <t> enable row level security;\n'
      '  alter table <t> force  row level security;\n'
      'plus tenant_read / tenant_write policies. If the table is genuinely '
      'not tenant-scoped, enable RLS anyway and write an explicit policy '
      'saying so.',
      array_to_string(offending, E'\n  ');
  end if;
end $$;

/*
 * Second assertion: a table with RLS enabled but no policy at all denies
 * everything, which usually means someone enabled RLS to satisfy the check
 * above and forgot the policies. That fails closed, so it is not a security
 * problem — but it is a bug, and it surfaces as a mystifying empty screen.
 */
do $$
declare
  policyless text[];
begin
  select array_agg(format('public.%I', c.relname) order by c.relname)
    into policyless
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and c.relrowsecurity
    and c.relname not in ('audit_logs')  -- intentionally policy-free for writes
    and not exists (
      select 1 from pg_policy p where p.polrelid = c.oid
    );

  if policyless is not null then
    raise warning
      E'RLS enabled but no policies defined on:\n  %\n'
      'These tables currently deny all client access.',
      array_to_string(policyless, E'\n  ');
  end if;
end $$;
