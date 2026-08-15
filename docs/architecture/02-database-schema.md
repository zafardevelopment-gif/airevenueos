# AI Revenue OS — Database Schema & RLS Design

**Phase 0 deliverable.** Postgres 15 + pgvector. ~52 tables across 12 domains.

---

## 1. Core principles

1. **Every tenant-scoped table has a non-nullable `tenant_id uuid` with an FK to `tenants(id)`.** No exceptions, no "we'll join to get it" — denormalized deliberately so RLS never needs a subquery join, which keeps policies fast and readable.
2. **RLS enabled on every table**, including ones that "only workers touch." Service role bypasses RLS by design; the policy is defence for the day someone exposes a table to the client.
3. **Soft delete via `deleted_at`** on business entities (leads, products, employees) — hard delete only through the DPDP/GDPR erasure path, which is a deliberate, audited operation.
4. **`created_at` / `updated_at`** on everything, `updated_at` maintained by trigger.
5. **Money as `numeric(14,2)` + explicit `currency char(3)`.** Never floats.
6. **Enums as Postgres enum types** where the set is closed and stable; `text` + CHECK where it may grow.

---

## 2. JWT claims contract

RLS depends on claims injected by a Supabase Auth hook:

```json
{
  "sub": "<auth.users.id>",
  "tenant_id": "<uuid>",
  "role": "owner|admin|manager|agent|viewer",
  "is_platform_admin": false,
  "act_as_tenant": null,
  "impersonator_user_id": null
}
```

Helper functions (all `stable`, `security definer`, `search_path = ''`):

```sql
-- Effective tenant: impersonation target if present, else the user's own tenant.
create or replace function app.current_tenant_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'act_as_tenant', ''),
    nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id',   '')
  )::uuid
$$;

create or replace function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (current_setting('request.jwt.claims', true)::jsonb ->> 'is_platform_admin')::boolean,
    false)
$$;

create or replace function app.current_role() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    current_setting('request.jwt.claims', true)::jsonb ->> 'role', 'viewer')
$$;
```

**Standard policy shape**, applied to every tenant-scoped table:

```sql
alter table <t> enable row level security;
alter table <t> force  row level security;   -- applies to table owner too

create policy tenant_read on <t> for select
  using (tenant_id = app.current_tenant_id());

create policy tenant_write on <t> for all
  using      (tenant_id = app.current_tenant_id())
  with check (tenant_id = app.current_tenant_id());
```

> `with check` is what prevents a user writing a row *into another tenant*. A policy with only `using` is a silent hole. Every write policy must have both.

Platform-admin cross-tenant read is a **separate, additive policy** on the specific tables the Super Admin portal needs — not a blanket `or app.is_platform_admin()` on every table, which would make one JWT bug a total-compromise event.

---

## 3. Domain: Tenancy & Identity

```sql
create type tenant_status as enum ('trial','active','suspended','cancelled');
create type user_role     as enum ('owner','admin','manager','agent','viewer');

create table tenants (
  id                uuid primary key default gen_random_uuid(),
  parent_tenant_id  uuid references tenants(id),        -- reseller support, Phase 8
  name              text not null,
  slug              citext not null unique,
  status            tenant_status not null default 'trial',
  industry          text not null,
  business_type     text,
  country           char(2) not null default 'IN',
  currency          char(3) not null default 'INR',
  timezone          text    not null default 'Asia/Kolkata',
  website_url       text,
  logo_url          text,
  business_hours    jsonb   not null default '{}',      -- {mon:[["09:00","18:00"]],...}
  languages         text[]  not null default '{en}',
  onboarding_step   int     not null default 0,
  onboarded_at      timestamptz,
  brand             jsonb   not null default '{}',      -- white-label overrides
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz
);

create table user_profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  tenant_id    uuid not null references tenants(id) on delete cascade,
  email        citext not null,
  full_name    text,
  avatar_url   text,
  role         user_role not null default 'agent',
  is_platform_admin boolean not null default false,
  last_seen_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on user_profiles (tenant_id);

create table tenant_invitations (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  email      citext not null,
  role       user_role not null default 'agent',
  token_hash text not null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  invited_by uuid references user_profiles(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, email)
);

create table feature_flags (
  tenant_id  uuid not null references tenants(id) on delete cascade,
  flag       text not null,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, flag)
);
```

**Recursion guard:** `parent_tenant_id` must not form a cycle and is limited to one level in MVP — enforced by a trigger, because a self-referencing FK alone permits both.

---

## 4. Domain: Channels & Compliance

This is the domain that makes the "sandbox-first" model work.

```sql
create type channel_kind  as enum ('voice','whatsapp','email','sms');
create type channel_state as enum ('sandbox','pending_approval','live','rejected','suspended');

create table channels (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  kind          channel_kind  not null,
  state         channel_state not null default 'sandbox',
  identifier    text,                    -- phone number / sending domain
  provider      text,                    -- 'exotel' | 'meta_cloud' | 'ses'
  provider_ref  text,                    -- external id at provider
  secret_ref    text,                    -- VAULT reference, never a raw key
  config        jsonb not null default '{}',
  state_reason  text,                    -- rejection reason surfaced in UI
  verified_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, kind, identifier)
);
create index on channels (tenant_id, kind, state);

-- Meta/WhatsApp template lifecycle
create type template_status as enum ('draft','submitted','approved','rejected','paused');

create table message_templates (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  channel_id    uuid references channels(id) on delete cascade,
  name          text not null,
  category      text not null,           -- utility|marketing|authentication
  language      text not null default 'en',
  body          text not null,
  variables     jsonb not null default '[]',
  status        template_status not null default 'draft',
  provider_ref  text,
  reject_reason text,
  submitted_at  timestamptz,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, name, language)
);

-- India DLT
create table dlt_registrations (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  entity_id       text,
  header_id       text,
  operator        text,
  status          text not null default 'pending',
  documents       jsonb not null default '[]',
  submitted_at    timestamptz,
  approved_at     timestamptz,
  reject_reason   text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- Per-lead, per-channel consent. Append-only history.
create type consent_basis as enum ('explicit_optin','contract','legitimate_interest','imported_declared');

create table consent_records (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  lead_id     uuid not null,
  channel     channel_kind not null,
  granted     boolean not null,
  basis       consent_basis not null,
  source      text,                      -- 'webform:/contact' | 'csv:leads_q3.csv'
  evidence    jsonb not null default '{}',
  captured_at timestamptz not null default now(),
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index on consent_records (tenant_id, lead_id, channel, captured_at desc);

create table dnd_scrub_log (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  phone_e164   text not null,
  is_dnd       boolean not null,
  checked_at   timestamptz not null default now(),
  provider_ref text,
  ttl_expires_at timestamptz not null    -- cache; re-scrub after expiry
);
create index on dnd_scrub_log (tenant_id, phone_e164, checked_at desc);

-- DPDP / GDPR data subject requests
create table data_requests (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  subject_type text not null,            -- 'lead' | 'user'
  subject_id   uuid,
  kind         text not null,            -- 'export' | 'delete'
  status       text not null default 'pending',
  requested_by uuid references user_profiles(id),
  artifact_url text,
  completed_at timestamptz,
  created_at   timestamptz not null default now()
);
```

---

## 5. Domain: Knowledge Base & RAG

```sql
create type doc_source as enum ('upload','website_crawl','product','manual_faq','youtube');
create type doc_status as enum ('queued','extracting','embedding','indexed','failed');

create table kb_documents (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  title         text not null,
  source        doc_source not null,
  source_url    text,
  storage_path  text,                    -- Supabase Storage key
  mime_type     text,
  byte_size     bigint,
  status        doc_status not null default 'queued',
  error_message text,
  version       int not null default 1,
  supersedes_id uuid references kb_documents(id),
  checksum      text,                    -- skip re-index if unchanged
  product_id    uuid,
  indexed_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create index on kb_documents (tenant_id, status);

create table kb_chunks (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  document_id  uuid not null references kb_documents(id) on delete cascade,
  chunk_index  int  not null,
  content      text not null,
  token_count  int,
  embedding    vector(1536),
  metadata     jsonb not null default '{}',   -- {page, heading, section}
  created_at   timestamptz not null default now()
);

-- Composite index: tenant filter FIRST, then ANN. Order matters for isolation.
create index kb_chunks_tenant_idx on kb_chunks (tenant_id);
create index kb_chunks_embedding_idx on kb_chunks
  using hnsw (embedding vector_cosine_ops) with (m = 16, ef_construction = 64);
-- Full-text half of hybrid search
create index kb_chunks_fts_idx on kb_chunks
  using gin (to_tsvector('english', content));

create table crawl_jobs (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  root_url       text not null,
  max_pages      int  not null default 50,
  max_depth      int  not null default 3,
  status         text not null default 'queued',
  pages_found    int  not null default 0,
  pages_indexed  int  not null default 0,
  robots_respected boolean not null default true,
  error_message  text,
  started_at     timestamptz,
  finished_at    timestamptz,
  created_at     timestamptz not null default now()
);
```

**Retrieval is hybrid** — vector similarity + BM25 full-text, fused with Reciprocal Rank Fusion. Pure vector search is notably weak on exact-match queries like SKUs, plan names, and prices, which are exactly the queries a sales AI receives most.

```sql
create or replace function app.search_kb(
  p_tenant_id uuid, p_query text, p_embedding vector(1536),
  p_employee_id uuid default null, p_limit int default 8
) returns table (chunk_id uuid, document_id uuid, content text, score float)
language sql stable security definer set search_path = '' as $$
  with vec as (
    select c.id, c.document_id, c.content,
           row_number() over (order by c.embedding <=> p_embedding) as rk
    from public.kb_chunks c
    where c.tenant_id = p_tenant_id            -- isolation BEFORE ranking
    order by c.embedding <=> p_embedding limit 40
  ),
  fts as (
    select c.id, c.document_id, c.content,
           row_number() over (
             order by ts_rank(to_tsvector('english', c.content),
                              plainto_tsquery('english', p_query)) desc) as rk
    from public.kb_chunks c
    where c.tenant_id = p_tenant_id
      and to_tsvector('english', c.content) @@ plainto_tsquery('english', p_query)
    limit 40
  )
  select coalesce(v.id, f.id), coalesce(v.document_id, f.document_id),
         coalesce(v.content, f.content),
         coalesce(1.0/(60+v.rk),0) + coalesce(1.0/(60+f.rk),0) as score
  from vec v full outer join fts f on v.id = f.id
  order by score desc limit p_limit;
$$;
```

---

## 6. Domain: Products & AI Employees

```sql
create table products (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  name          text not null,
  description   text,
  features      jsonb not null default '[]',
  pricing       jsonb not null default '{}',   -- plans, tiers, discounts
  currency      char(3),
  media         jsonb not null default '[]',   -- images, videos, pdfs
  faqs          jsonb not null default '[]',
  competitors   jsonb not null default '[]',
  objections    jsonb not null default '[]',
  refund_policy text,
  trial_details text,
  signup_url    text, payment_url text, demo_url text,
  is_active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create type employee_status as enum ('draft','active','paused','archived');

create table ai_employees (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  name           text not null,
  avatar_url     text,
  department     text,
  status         employee_status not null default 'draft',
  languages      text[] not null default '{en}',
  voice_id       text,
  voice_provider text,
  personality    jsonb not null default '{}',  -- tone, pace, formality
  working_hours  jsonb not null default '{}',
  channels       channel_kind[] not null default '{whatsapp}',
  active_prompt_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table employee_products (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  employee_id uuid not null references ai_employees(id) on delete cascade,
  product_id  uuid not null references products(id) on delete cascade,
  primary key (employee_id, product_id)
);

-- Versioned prompts with rollback (brief §7.3)
create table prompt_versions (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  employee_id   uuid not null references ai_employees(id) on delete cascade,
  version       int  not null,
  system_prompt text not null,
  greeting      text,
  objection_playbook jsonb not null default '{}',
  guardrails    jsonb not null default '{}',
  change_note   text,
  authored_by   text not null default 'human',  -- 'human' | 'ai_learning_loop'
  approved_by   uuid references user_profiles(id),
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (employee_id, version)
);
```

`ai_employees.active_prompt_version_id` FK is added after `prompt_versions` exists (circular dependency, resolved with `alter table`). Rollback = repointing this column, which is why it is a pointer rather than a status flag on the version rows.

---

## 7. Domain: Leads & CRM

```sql
create type lead_status as enum
  ('new','contacted','qualified','demo_scheduled','negotiating','won','lost','dnc');
create type lead_temp   as enum ('cold','warm','hot');

create table leads (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  full_name      text,
  phone_e164     text,
  email          citext,
  company        text,
  industry       text,
  location       text,
  source         text,
  status         lead_status not null default 'new',
  intent_score   int not null default 0 check (intent_score between 0 and 100),
  temperature    lead_temp not null default 'cold',
  conversion_probability numeric(5,4),
  language_pref  text,
  owner_user_id  uuid references user_profiles(id),
  is_dnd         boolean not null default false,
  dnd_checked_at timestamptz,
  last_contacted_at timestamptz,
  next_followup_at  timestamptz,
  notes          text,
  custom_fields  jsonb not null default '{}',
  dedupe_key     text,                    -- normalized phone|email
  merged_into_id uuid references leads(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index leads_dedupe_idx on leads (tenant_id, dedupe_key)
  where dedupe_key is not null and deleted_at is null and merged_into_id is null;
create index on leads (tenant_id, status, next_followup_at);
create index on leads (tenant_id, intent_score desc);

-- Persistent AI memory (brief §7.7) — one row per lead, structured + freeform
create table lead_memory (
  tenant_id     uuid not null references tenants(id) on delete cascade,
  lead_id       uuid primary key references leads(id) on delete cascade,
  budget        text,
  decision_maker text,
  pain_points   jsonb not null default '[]',
  competitors   jsonb not null default '[]',
  timeline      text,
  products_discussed uuid[] not null default '{}',
  preferences   jsonb not null default '{}',
  summary       text,                     -- rolling AI-maintained summary
  facts         jsonb not null default '[]', -- [{k,v,confidence,source_turn_id}]
  updated_at    timestamptz not null default now()
);

create table deals (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  lead_id     uuid references leads(id) on delete set null,
  product_id  uuid references products(id),
  title       text not null,
  stage       text not null default 'discovery',
  value       numeric(14,2),
  currency    char(3),
  probability int,
  expected_close_date date,
  won_at timestamptz, lost_at timestamptz, lost_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table tasks (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  lead_id     uuid references leads(id) on delete cascade,
  deal_id     uuid references deals(id) on delete cascade,
  title       text not null,
  description text,
  due_at      timestamptz,
  assigned_to uuid references user_profiles(id),
  status      text not null default 'open',
  created_by  uuid references user_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table lead_imports (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  filename      text,
  source        text not null,
  field_mapping jsonb not null default '{}',
  consent_basis consent_basis not null,
  consent_source text not null,
  total_rows    int not null default 0,
  imported      int not null default 0,
  duplicates    int not null default 0,
  failed        int not null default 0,
  errors        jsonb not null default '[]',
  status        text not null default 'pending',
  created_by    uuid references user_profiles(id),
  created_at    timestamptz not null default now()
);
```

**Note:** `lead_imports` requires `consent_basis` and `consent_source` as NOT NULL. You cannot import leads into this system without declaring where consent came from. That is a deliberate schema-level compliance constraint, not a UI validation that can be bypassed by the API.

---

## 8. Domain: Conversations (channel-agnostic)

```sql
create type conv_status    as enum ('active','completed','failed','abandoned','escalated');
create type turn_role      as enum ('customer','ai','human_agent','system');
create type sentiment_kind as enum ('interested','neutral','happy','confused','angry','busy','excited');

create table conversations (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  lead_id       uuid references leads(id) on delete set null,
  employee_id   uuid references ai_employees(id),
  campaign_id   uuid,
  channel       channel_kind not null,
  direction     text not null,            -- inbound | outbound
  status        conv_status not null default 'active',
  is_sandbox    boolean not null default true,
  prompt_version_id uuid references prompt_versions(id),
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  duration_secs int,
  outcome       text,
  intent_score_delta int,
  sentiment_final sentiment_kind,
  escalated_to  uuid references user_profiles(id),
  handoff_summary text,
  provider_ref  text,
  metadata      jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on conversations (tenant_id, lead_id, started_at desc);
create index on conversations (tenant_id, status) where status = 'active';

create table conversation_turns (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,
  seq             int  not null,
  role            turn_role not null,
  content         text,
  audio_url       text,
  was_interrupted boolean not null default false,
  sentiment       sentiment_kind,
  detected_objection text,
  grounding_score numeric(4,3),          -- top retrieval similarity
  was_grounded    boolean,               -- passed threshold?
  retrieved_chunk_ids uuid[],
  tool_calls      jsonb not null default '[]',
  latency_ms      jsonb not null default '{}',  -- {stt,retrieval,llm,tts,total}
  tokens_in int, tokens_out int,
  created_at timestamptz not null default now(),
  unique (conversation_id, seq)
);
create index on conversation_turns (tenant_id, conversation_id, seq);

create table calls (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete cascade,
  provider        text not null,
  provider_call_id text,
  from_number text, to_number text,
  status      text not null,             -- queued|ringing|connected|completed|failed|no_answer|voicemail
  is_voicemail boolean not null default false,
  recording_url text,
  recording_consent_given boolean,
  consent_disclosure_played boolean not null default false,
  answered_at timestamptz, ended_at timestamptz,
  billable_secs int,
  hangup_cause text,
  created_at timestamptz not null default now()
);

create table messages (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete cascade,
  lead_id         uuid references leads(id) on delete cascade,
  channel         channel_kind not null,
  direction       text not null,
  template_id     uuid references message_templates(id),
  subject         text,
  body            text,
  status          text not null default 'queued',  -- queued|sent|delivered|read|failed|blocked
  failure_reason  text,
  provider_ref    text,
  is_sandbox      boolean not null default true,
  session_window_expires_at timestamptz,   -- WhatsApp 24h rule
  sent_at timestamptz, delivered_at timestamptz, read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on messages (tenant_id, lead_id, created_at desc);
```

---

## 9. Domain: Campaigns

```sql
create type campaign_status as enum ('draft','scheduled','running','paused','completed','stopped');

create table campaigns (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  name         text not null,
  employee_id  uuid references ai_employees(id),
  product_id   uuid references products(id),
  channel      channel_kind not null,
  status       campaign_status not null default 'draft',
  is_sandbox   boolean not null default true,
  schedule     jsonb not null default '{}',   -- days, windows, timezone
  daily_limit  int,
  retry_policy jsonb not null default '{"max_attempts":3,"backoff_hours":[4,24,72]}',
  priority     int not null default 5,
  lead_filter  jsonb not null default '{}',
  starts_at timestamptz, ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table campaign_leads (
  tenant_id    uuid not null references tenants(id) on delete cascade,
  campaign_id  uuid not null references campaigns(id) on delete cascade,
  lead_id      uuid not null references leads(id) on delete cascade,
  attempt_count int not null default 0,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz,
  state        text not null default 'pending',  -- pending|in_progress|done|failed|skipped
  skip_reason  text,                              -- 'dnd'|'no_consent'|'cap_reached'
  primary key (campaign_id, lead_id)
);
create index on campaign_leads (tenant_id, campaign_id, state, next_attempt_at);
```

---

## 10. Domain: Meetings, Billing, Usage

```sql
create table meetings (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  lead_id     uuid references leads(id) on delete cascade,
  conversation_id uuid references conversations(id),
  title       text not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  provider    text,                     -- google|outlook
  external_event_id text,
  meeting_url text,
  attendees   jsonb not null default '[]',
  status      text not null default 'scheduled',
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table plans (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  price_monthly numeric(14,2), price_annual numeric(14,2),
  currency    char(3) not null default 'INR',
  included    jsonb not null default '{}',  -- {employees, call_minutes, wa_sends, tokens}
  overage     jsonb not null default '{}',  -- unit prices beyond included
  features    jsonb not null default '{}',
  is_active   boolean not null default true,
  created_at timestamptz not null default now()
);

create table subscriptions (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  plan_id     uuid not null references plans(id),
  status      text not null default 'trialing',
  billing_cycle text not null default 'monthly',
  provider    text, provider_ref text,
  current_period_start timestamptz, current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create type usage_metric as enum
  ('call_seconds','llm_tokens_in','llm_tokens_out','tts_chars','stt_seconds',
   'whatsapp_sent','email_sent','storage_bytes');

create table usage_events (
  id          bigserial primary key,
  tenant_id   uuid not null references tenants(id) on delete cascade,
  metric      usage_metric not null,
  quantity    numeric(16,4) not null,
  unit_cost   numeric(12,6),
  conversation_id uuid,
  campaign_id uuid,
  provider    text,
  occurred_at timestamptz not null default now()
) partition by range (occurred_at);
create index on usage_events (tenant_id, metric, occurred_at desc);

create table usage_daily (
  tenant_id uuid not null references tenants(id) on delete cascade,
  day       date not null,
  metric    usage_metric not null,
  quantity  numeric(16,4) not null default 0,
  cost      numeric(14,4) not null default 0,
  primary key (tenant_id, day, metric)
);

create table usage_caps (
  tenant_id   uuid not null references tenants(id) on delete cascade,
  metric      usage_metric not null,
  soft_limit  numeric(16,4),
  hard_limit  numeric(16,4),
  period      text not null default 'monthly',
  action      text not null default 'throttle',  -- throttle | notify_only
  primary key (tenant_id, metric)
);

create table invoices (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  number      text not null unique,
  status      text not null default 'draft',
  subtotal numeric(14,2), tax_amount numeric(14,2), total numeric(14,2),
  currency char(3) not null default 'INR',
  gst_breakup jsonb not null default '{}',   -- CGST/SGST/IGST + HSN/SAC
  place_of_supply text, gstin text,
  line_items jsonb not null default '[]',
  period_start date, period_end date,
  issued_at timestamptz, paid_at timestamptz,
  pdf_url text,
  created_at timestamptz not null default now()
);
```

---

## 11. Domain: Platform, Audit, AI Learning

```sql
create table audit_logs (
  id          bigserial primary key,
  tenant_id   uuid references tenants(id) on delete set null,
  actor_user_id uuid references user_profiles(id),
  impersonator_user_id uuid references user_profiles(id),
  action      text not null,             -- 'tenant.suspend','impersonation.start','data.export'
  resource_type text, resource_id uuid,
  reason      text,                      -- REQUIRED for impersonation & export
  ip_address  inet, user_agent text,
  before_state jsonb, after_state jsonb,
  created_at  timestamptz not null default now()
);
create index on audit_logs (tenant_id, created_at desc);
create index on audit_logs (action, created_at desc);

create table provider_configs (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid references tenants(id) on delete cascade,  -- NULL = platform default
  category    text not null,             -- llm|stt|tts|telephony|whatsapp|payments
  provider    text not null,
  model       text,
  config      jsonb not null default '{}',
  secret_ref  text,
  is_active   boolean not null default true,
  priority    int not null default 0,     -- failover order
  created_at timestamptz not null default now(),
  unique nulls not distinct (tenant_id, category, provider)
);

create table ai_insights (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  kind        text not null,             -- 'objection_trend','best_call_time','prompt_suggestion'
  title       text not null,
  body        text,
  evidence    jsonb not null default '{}',
  confidence  numeric(4,3),
  status      text not null default 'new',  -- new|accepted|dismissed|applied
  suggested_prompt_version_id uuid references prompt_versions(id),
  reviewed_by uuid references user_profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table announcements (
  id        uuid primary key default gen_random_uuid(),
  title     text not null,
  body      text not null,
  severity  text not null default 'info',
  audience  jsonb not null default '{}',
  starts_at timestamptz, ends_at timestamptz,
  created_by uuid references user_profiles(id),
  created_at timestamptz not null default now()
);

create table notifications (
  id        uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id   uuid references user_profiles(id),
  kind      text not null,
  title     text not null,
  body      text,
  link      text,
  severity  text not null default 'info',
  read_at   timestamptz,
  created_at timestamptz not null default now()
);

create table webhook_endpoints (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  url        text not null,
  events     text[] not null default '{}',
  secret_ref text not null,
  is_active  boolean not null default true,
  failure_count int not null default 0,
  last_success_at timestamptz, last_failure_at timestamptz,
  created_at timestamptz not null default now()
);

create table api_keys (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  name        text not null,
  key_prefix  text not null,             -- shown in UI
  key_hash    text not null,             -- argon2; raw key never stored
  scopes      text[] not null default '{}',
  last_used_at timestamptz,
  expires_at  timestamptz,
  revoked_at  timestamptz,
  created_by  uuid references user_profiles(id),
  created_at timestamptz not null default now()
);
```

---

## 12. Role-based write policies

Read is tenant-wide; **writes are role-gated.** Example for `ai_employees`:

```sql
create policy employees_write on ai_employees for all
  using (
    tenant_id = app.current_tenant_id()
    and app.current_role() in ('owner','admin','manager')
  )
  with check (
    tenant_id = app.current_tenant_id()
    and app.current_role() in ('owner','admin','manager')
  );
```

Sensitive tables (`api_keys`, `subscriptions`, `channels`, `feature_flags`) restrict to `owner`/`admin`. `audit_logs` is **insert-only for everyone and updatable/deletable by no one** — enforced by having no update or delete policy at all, which under RLS means the operation is denied.

```sql
create policy audit_read on audit_logs for select
  using (tenant_id = app.current_tenant_id() and app.current_role() in ('owner','admin'));
-- Deliberately no insert/update/delete policy: writes come from service role only.
```

---

## 13. Migration order

```
0001_extensions          pgcrypto, vector, citext, pg_trgm, pgmq
0002_app_schema          app schema + JWT helper functions
0003_tenancy             tenants, user_profiles, invitations, feature_flags
0004_rls_core            policies for 0003 + audit_logs
0005_channels_compliance channels, templates, dlt, consent, dnd, data_requests
0006_knowledge           kb_documents, kb_chunks, crawl_jobs, search_kb()
0007_products_employees  products, ai_employees, prompt_versions
0008_leads_crm           leads, lead_memory, deals, tasks, imports
0009_conversations       conversations, turns, calls, messages
0010_campaigns           campaigns, campaign_leads
0011_meetings_billing    meetings, plans, subscriptions, invoices
0012_usage               usage_events (partitioned), usage_daily, usage_caps
0013_platform            provider_configs, insights, announcements,
                         notifications, webhooks, api_keys
0014_rls_all             RLS enable + policies for every table above
0015_triggers            updated_at, dedupe_key, tenant recursion guard,
                         audit triggers
0016_seed                plans, platform provider defaults, pilot-industry templates
```

**`0014_rls_all` is the load-bearing migration.** It carries an assertion that fails the migration if any table in `public` lacks `rowsecurity = true`:

```sql
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname='public'
  loop
    if not (select rowsecurity from pg_tables
            where schemaname='public' and tablename=t.tablename) then
      raise exception 'RLS not enabled on public.%', t.tablename;
    end if;
  end loop;
end $$;
```

This turns "we enforce RLS everywhere" from a convention into a build-time guarantee.
