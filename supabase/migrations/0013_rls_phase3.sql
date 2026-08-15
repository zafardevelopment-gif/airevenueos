-- 0013_rls_phase3
--
-- RLS for leads, memory, conversations, turns, calls, messages.

select app.apply_tenant_policies('leads', array['owner', 'admin', 'manager', 'agent']);
select app.apply_tenant_policies('calls', array['owner', 'admin', 'manager', 'agent']);
select app.apply_tenant_policies('messages', array['owner', 'admin', 'manager', 'agent']);

-- ---------------------------------------------------------------------------
-- lead_memory
-- ---------------------------------------------------------------------------

/*
 * Primary key is `lead_id`, not `id` — the standard helper assumes a `tenant_id`
 * column plus role-gated writes, which still applies, but every agent needs
 * write access since memory updates during a live conversation, not just for
 * managers configuring things.
 */
alter table lead_memory enable row level security;
alter table lead_memory force  row level security;

create policy lead_memory_select on lead_memory for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy lead_memory_write on lead_memory for all to authenticated
  using (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager', 'agent')
  )
  with check (
    tenant_id = app.current_tenant_id()
    and app.has_role('owner', 'admin', 'manager', 'agent')
  );

-- ---------------------------------------------------------------------------
-- conversations
-- ---------------------------------------------------------------------------

alter table conversations enable row level security;
alter table conversations force  row level security;

create policy conversations_select on conversations for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

/*
 * Clients may only ever read conversations, never write them directly.
 *
 * A conversation row is written exclusively by the conversation engine
 * (service role) as it processes turns — a client-writable conversations
 * table would let a user fabricate a completed call that never happened, or
 * silently edit an outcome after the fact. Escalation and human-takeover
 * actions go through dedicated RPCs (Phase 6), not raw table writes.
 */
comment on table conversations is
  'Read-only to clients. Written by the conversation engine (service role) as '
  'a channel-agnostic record — see docs/architecture/01-system-architecture.md §4.';

-- ---------------------------------------------------------------------------
-- conversation_turns
-- ---------------------------------------------------------------------------

alter table conversation_turns enable row level security;
alter table conversation_turns force  row level security;

create policy conversation_turns_select on conversation_turns for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- No write policy: turns are an immutable log of what was actually said,
-- written only by the conversation engine. Same reasoning as audit_logs.

comment on table conversation_turns is
  'Read-only to clients, insert-only via service role. This is the record of '
  'what a customer actually heard — including interruptions — and must never '
  'be editable through the API.';

-- ---------------------------------------------------------------------------
-- Ensure RLS coverage is total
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
