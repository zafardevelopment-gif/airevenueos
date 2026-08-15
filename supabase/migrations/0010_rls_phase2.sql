-- 0010_rls_phase2
--
-- RLS for every table added in 0007–0009.
--
-- Same conventions as 0004: enable + force, and every write policy carries
-- BOTH `using` and `with check`. A policy with only `using` filters which rows
-- you may modify but not what you may set them to — it lets a user write rows
-- into another tenant, which is the exact leak RLS exists to prevent.

-- ---------------------------------------------------------------------------
-- Helper: standard tenant policies
-- ---------------------------------------------------------------------------

/*
 * Applies the read + role-gated write pair to a table.
 *
 * Written as a DO-block helper rather than repeated by hand because this
 * migration adds eleven tables. Eleven hand-written policy pairs is eleven
 * chances to omit a `with check`.
 */
create or replace function app.apply_tenant_policies(
  p_table      text,
  p_write_roles text[] default array['owner', 'admin', 'manager']
)
returns void
language plpgsql
as $$
declare
  v_roles text := array_to_string(
    array(select quote_literal(r) from unnest(p_write_roles) r), ', ');
begin
  execute format('alter table public.%I enable row level security', p_table);
  execute format('alter table public.%I force  row level security', p_table);

  execute format($f$
    create policy %I on public.%I for select to authenticated
    using (
      tenant_id = app.current_tenant_id()
      or (app.is_platform_admin() and not app.is_impersonating())
    )
  $f$, p_table || '_select', p_table);

  execute format($f$
    create policy %I on public.%I for all to authenticated
    using      (tenant_id = app.current_tenant_id() and app.has_role(%s))
    with check (tenant_id = app.current_tenant_id() and app.has_role(%s))
  $f$, p_table || '_write', p_table, v_roles, v_roles);
end;
$$;

-- ---------------------------------------------------------------------------
-- Channels & compliance
-- ---------------------------------------------------------------------------

-- Channels hold credentials and control what reaches real customers; managers
-- do not get write access.
select app.apply_tenant_policies('channels', array['owner', 'admin']);
select app.apply_tenant_policies('message_templates');
select app.apply_tenant_policies('dlt_registrations', array['owner', 'admin']);
select app.apply_tenant_policies('data_requests', array['owner', 'admin']);

/*
 * Consent records are append-only.
 *
 * A withdrawal is a new row with `granted = false`, never an UPDATE. Under
 * DPDP and GDPR the question is "what was the consent state on the day you
 * contacted this person" — an UPDATE destroys the ability to answer it, and
 * that answer is the entire evidentiary value of the table.
 */
alter table consent_records enable row level security;
alter table consent_records force  row level security;

create policy consent_records_select on consent_records for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy consent_records_insert on consent_records for insert to authenticated
  with check (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager', 'agent')
  );

-- Deliberately no UPDATE or DELETE policy: under RLS that means denied.

comment on table consent_records is
  'Append-only. No UPDATE/DELETE policy exists, so consent history cannot be '
  'rewritten through the API — which is what makes it usable as evidence.';

/*
 * DND scrub results are written by the compliance worker (service role) and
 * are read-only to clients. A tenant that could edit its own scrub log could
 * mark a DND number clean and then legally call it.
 */
alter table dnd_scrub_log enable row level security;
alter table dnd_scrub_log force  row level security;

create policy dnd_scrub_log_select on dnd_scrub_log for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- ---------------------------------------------------------------------------
-- Knowledge base
-- ---------------------------------------------------------------------------

select app.apply_tenant_policies('kb_documents');
select app.apply_tenant_policies('crawl_jobs');
select app.apply_tenant_policies('kb_faqs');

/*
 * Chunks are machine-generated and read-only to clients.
 *
 * Allowing a client to write chunks would let a tenant inject arbitrary text
 * into their own retrieval corpus without it passing extraction — a prompt-
 * injection surface with no upside, since chunks are always derived from a
 * document the tenant already controls.
 */
alter table kb_chunks enable row level security;
alter table kb_chunks force  row level security;

create policy kb_chunks_select on kb_chunks for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- ---------------------------------------------------------------------------
-- Products & employees
-- ---------------------------------------------------------------------------

select app.apply_tenant_policies('products');
select app.apply_tenant_policies('ai_employees');
select app.apply_tenant_policies('employee_products');
select app.apply_tenant_policies('sandbox_sessions',
                                 array['owner', 'admin', 'manager', 'agent']);

/*
 * Prompt versions are insert-and-read only.
 *
 * Editing a published version in place would break the audit trail — a
 * conversation logged against version 7 must always be traceable to the exact
 * text that produced it. Changes create a new version; going live goes through
 * `app.publish_prompt_version`, which requires approval and writes an audit row.
 */
alter table prompt_versions enable row level security;
alter table prompt_versions force  row level security;

create policy prompt_versions_select on prompt_versions for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy prompt_versions_insert on prompt_versions for insert to authenticated
  with check (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager')
  );

-- ---------------------------------------------------------------------------
-- Storage: knowledge base uploads
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'knowledge', 'knowledge', false, 52428800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/msword',
    'application/vnd.ms-excel',
    'application/vnd.ms-powerpoint',
    'text/plain', 'text/csv', 'text/markdown'
  ]
)
on conflict (id) do nothing;

/*
 * Tenant isolation in Storage.
 *
 * Object keys are `<tenant_id>/<document_id>/<filename>`, so the first path
 * segment is the tenant. Without these policies the bucket would be a hole
 * straight through the RLS model — every uploaded price list and contract
 * readable by any authenticated user.
 */
create policy knowledge_read on storage.objects for select to authenticated
  using (
    bucket_id = 'knowledge'
    and (storage.foldername(name))[1] = app.current_tenant_id()::text
  );

create policy knowledge_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'knowledge'
    and (storage.foldername(name))[1] = app.current_tenant_id()::text
    and app.has_role('owner', 'admin', 'manager')
  );

create policy knowledge_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'knowledge'
    and (storage.foldername(name))[1] = app.current_tenant_id()::text
    and app.has_role('owner', 'admin', 'manager')
  );

-- ---------------------------------------------------------------------------
-- Re-run the RLS assertion from 0006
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
