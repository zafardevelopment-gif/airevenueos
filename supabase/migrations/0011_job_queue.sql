-- 0011_job_queue
--
-- Background job queue.
--
-- Postgres-native rather than Redis or SQS: one less system to operate,
-- transactional enqueue alongside the business write (so a document row and
-- its ingestion job can never disagree about whether work is pending), and
-- volumes at MVP scale are nowhere near Postgres limits.
--
-- Revisit if sustained throughput exceeds ~50 jobs/sec.

create table jobs (
  id            bigserial primary key,

  /*
   * Every job carries its tenant.
   *
   * The worker runs as service role and therefore outside RLS, so this column
   * is what `TenantScopedClient.for(job.tenant_id)` binds to. A job without a
   * tenant is a job that cannot be scoped — hence NOT NULL.
   */
  tenant_id     uuid not null references tenants(id) on delete cascade,

  kind          text not null,
  payload       jsonb not null default '{}'::jsonb,

  status        text not null default 'pending'
                  check (status in ('pending', 'running', 'completed', 'failed', 'dead')),

  attempts      int  not null default 0,
  max_attempts  int  not null default 3,

  /*
   * Lease-based locking.
   *
   * A worker claims a job by setting `locked_until` into the future. If it
   * crashes, the lease expires and another worker picks the job up — no
   * distributed lock service, no orphaned jobs waiting for a process that will
   * never return.
   */
  locked_until  timestamptz,
  locked_by     text,

  run_after     timestamptz not null default now(),
  last_error    text,

  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  completed_at  timestamptz
);

-- The claim query's exact access path: pending work that is due, oldest first.
create index jobs_claim_idx on jobs (run_after, id)
  where status = 'pending';

create index jobs_tenant_idx on jobs (tenant_id, status, created_at desc);
create index jobs_dead_idx   on jobs (created_at desc) where status = 'dead';

alter table jobs enable row level security;
alter table jobs force  row level security;

-- Tenants can see their own jobs (the UI shows ingestion progress) but never
-- write them — a client-enqueued job would run with service-role privileges.
create policy jobs_select on jobs for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- ---------------------------------------------------------------------------
-- Enqueue
-- ---------------------------------------------------------------------------

/*
 * Security definer so server actions can enqueue without a write policy.
 *
 * The tenant is taken from the caller's JWT rather than a parameter — a
 * parameter would let any authenticated user queue work against another
 * tenant, which is exactly the cross-tenant hole the worker design exists to
 * avoid.
 */
create or replace function app.enqueue_job(
  p_kind      text,
  p_payload   jsonb default '{}'::jsonb,
  p_run_after timestamptz default now()
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := app.current_tenant_id();
  v_id     bigint;
begin
  if v_tenant is null then
    raise exception 'No workspace in context.' using errcode = 'insufficient_privilege';
  end if;

  insert into public.jobs (tenant_id, kind, payload, run_after)
  values (v_tenant, p_kind, p_payload, p_run_after)
  returning id into v_id;

  return v_id;
end;
$$;

grant execute on function app.enqueue_job(text, jsonb, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Claim
-- ---------------------------------------------------------------------------

/*
 * Atomically claims a batch of jobs.
 *
 * `for update skip locked` is what makes this safe with multiple workers: each
 * transaction takes rows nobody else holds and skips the rest instead of
 * blocking. Without SKIP LOCKED, N workers polling the same queue serialise
 * behind one another and throughput collapses to single-worker levels.
 *
 * Service role only — never exposed to `authenticated`.
 */
create or replace function app.claim_jobs(
  p_worker_id   text,
  p_limit       int default 5,
  p_lease_secs  int default 300
)
returns setof jobs
language plpgsql
as $$
begin
  return query
  with claimed as (
    select j.id
    from public.jobs j
    where (
      -- Never started.
      (j.status = 'pending' and j.run_after <= now())
      -- Or claimed by a worker that died and let the lease lapse.
      or (j.status = 'running' and j.locked_until < now())
    )
    order by j.run_after, j.id
    limit p_limit
    for update skip locked
  )
  update public.jobs j
  set status       = 'running',
      attempts     = j.attempts + 1,
      locked_until = now() + make_interval(secs => p_lease_secs),
      locked_by    = p_worker_id,
      started_at   = coalesce(j.started_at, now())
  from claimed c
  where j.id = c.id
  returning j.*;
end;
$$;

revoke execute on function app.claim_jobs(text, int, int) from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Complete / fail
-- ---------------------------------------------------------------------------

create or replace function app.complete_job(p_job_id bigint)
returns void
language sql
as $$
  update public.jobs
  set status = 'completed', completed_at = now(), locked_until = null, locked_by = null
  where id = p_job_id;
$$;

/*
 * Records a failure and decides whether to retry.
 *
 * Exponential backoff with a cap: 1m, 4m, 9m … A job that has exhausted its
 * attempts moves to `dead` rather than being deleted, because the most useful
 * thing about a permanently failed job is the error message on it.
 */
create or replace function app.fail_job(
  p_job_id bigint,
  p_error  text,
  p_retryable boolean default true
)
returns void
language plpgsql
as $$
declare
  v_job record;
begin
  select * into v_job from public.jobs where id = p_job_id;
  if not found then return; end if;

  if not p_retryable or v_job.attempts >= v_job.max_attempts then
    update public.jobs
    set status = 'dead', last_error = p_error, completed_at = now(),
        locked_until = null, locked_by = null
    where id = p_job_id;
  else
    update public.jobs
    set status     = 'pending',
        last_error = p_error,
        run_after  = now() + make_interval(
                       secs => least(power(v_job.attempts, 2) * 60, 3600)),
        locked_until = null,
        locked_by  = null
    where id = p_job_id;
  end if;
end;
$$;

revoke execute on function app.complete_job(bigint) from authenticated, anon;
revoke execute on function app.fail_job(bigint, text, boolean) from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Usage metering
-- ---------------------------------------------------------------------------

create type usage_metric as enum (
  'llm_tokens_in', 'llm_tokens_out', 'embedding_tokens',
  'stt_seconds', 'tts_chars', 'call_seconds',
  'whatsapp_sent', 'email_sent', 'storage_bytes'
);

/*
 * Append-only usage events.
 *
 * Written at the moment spend occurs, not reconciled afterwards, so a runaway
 * campaign hits its cap and stops rather than producing a surprise invoice.
 */
create table usage_events (
  id              bigserial primary key,
  tenant_id       uuid not null references tenants(id) on delete cascade,
  metric          usage_metric not null,
  quantity        numeric(16,4) not null check (quantity >= 0),
  unit_cost       numeric(12,8),
  conversation_id uuid,
  job_id          bigint,
  provider        text,
  occurred_at     timestamptz not null default now()
);

create index usage_events_tenant_idx
  on usage_events (tenant_id, metric, occurred_at desc);

alter table usage_events enable row level security;
alter table usage_events force  row level security;

create policy usage_events_select on usage_events for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

-- Daily rollup, so dashboards never scan the raw event stream.
create table usage_daily (
  tenant_id uuid not null references tenants(id) on delete cascade,
  day       date not null,
  metric    usage_metric not null,
  quantity  numeric(16,4) not null default 0,
  cost      numeric(14,6) not null default 0,
  primary key (tenant_id, day, metric)
);

alter table usage_daily enable row level security;
alter table usage_daily force  row level security;

create policy usage_daily_select on usage_daily for select to authenticated
  using (
    tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create or replace function app.record_usage(
  p_tenant_id uuid,
  p_metric    usage_metric,
  p_quantity  numeric,
  p_unit_cost numeric default null,
  p_provider  text default null
)
returns void
language plpgsql
as $$
begin
  insert into public.usage_events (tenant_id, metric, quantity, unit_cost, provider)
  values (p_tenant_id, p_metric, p_quantity, p_unit_cost, p_provider);

  insert into public.usage_daily (tenant_id, day, metric, quantity, cost)
  values (p_tenant_id, current_date, p_metric, p_quantity,
          coalesce(p_quantity * p_unit_cost, 0))
  on conflict (tenant_id, day, metric) do update
  set quantity = public.usage_daily.quantity + excluded.quantity,
      cost     = public.usage_daily.cost + excluded.cost;
end;
$$;

revoke execute on function
  app.record_usage(uuid, usage_metric, numeric, numeric, text) from authenticated, anon;
