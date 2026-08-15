-- 0012_leads_conversations
--
-- Leads, persistent AI memory, and the channel-agnostic conversation record.
--
-- The conversation engine in packages/core does not know which channel it is
-- on (architecture doc §4) — `conversations` is the table that makes that
-- true at the data layer too. A voice call and a WhatsApp thread are the same
-- row shape; only `channel` and the child table (`calls` vs `messages`)
-- differ.

create type lead_status as enum
  ('new', 'contacted', 'qualified', 'demo_scheduled', 'negotiating', 'won', 'lost', 'dnc');
create type lead_temperature as enum ('cold', 'warm', 'hot');

create table leads (
  id             uuid primary key default extensions.gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,

  full_name      text,
  phone_e164     text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  email          extensions.citext,
  company        text,
  industry       text,
  location       text,
  source         text,

  status         lead_status not null default 'new',

  /*
   * Intent score, 0–100 (brief §7.8). Written only by the conversation
   * engine's intent-scoring module, never directly by a client — a lead's
   * temperature is a derived signal, not something a user should be able to
   * silently override.
   */
  intent_score   int not null default 0 check (intent_score between 0 and 100),
  temperature    lead_temperature not null default 'cold',
  conversion_probability numeric(5,4) check (conversion_probability between 0 and 1),

  language_pref  text,
  owner_user_id  uuid references user_profiles(id) on delete set null,

  is_dnd         boolean not null default false,
  dnd_checked_at timestamptz,

  last_contacted_at timestamptz,
  next_followup_at  timestamptz,
  notes          text,
  custom_fields  jsonb not null default '{}'::jsonb,

  /*
   * Deduplication key: normalized phone or email, computed at write time by
   * the application layer (not a generated column, since normalization needs
   * libphonenumber-grade logic no SQL expression can replicate).
   */
  dedupe_key     text,
  merged_into_id uuid references leads(id) on delete set null,

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

-- One dedupe key per tenant among live, un-merged leads. A merged lead keeps
-- its old key (for audit) but stops enforcing uniqueness on it.
create unique index leads_dedupe_idx on leads (tenant_id, dedupe_key)
  where dedupe_key is not null and deleted_at is null and merged_into_id is null;

create index leads_status_idx on leads (tenant_id, status, next_followup_at)
  where deleted_at is null;
create index leads_intent_idx on leads (tenant_id, intent_score desc)
  where deleted_at is null;
create index leads_phone_idx on leads (tenant_id, phone_e164) where phone_e164 is not null;
create index leads_email_idx on leads (tenant_id, email) where email is not null;

create trigger leads_touch
  before update on leads
  for each row execute function app.touch_updated_at();

create trigger leads_freeze_tenant
  before update on leads
  for each row execute function app.freeze_tenant_id();

-- Deferred FK from 0007: consent_records.lead_id had no reference because
-- leads did not exist yet.
alter table consent_records
  add constraint consent_records_lead_fk
  foreign key (lead_id) references leads(id) on delete cascade;

/*
 * A lead's intent score and temperature are set by the scoring engine
 * (service role), never directly by a client update. Same shape as
 * `protect_tenant_status` in migration 0004: RLS grants row access but cannot
 * restrict columns, so this is a trigger.
 */
create or replace function app.protect_lead_scoring()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if app.is_platform_admin() and not app.is_impersonating() then
    return new;
  end if;

  -- Service-role writes (no JWT claims set) bypass this check entirely, since
  -- current_tenant_id() would be null and the RLS policy already gates access
  -- separately for those.
  if current_setting('request.jwt.claims', true) = '' then
    return new;
  end if;

  if new.intent_score is distinct from old.intent_score
     or new.temperature is distinct from old.temperature
     or new.conversion_probability is distinct from old.conversion_probability then
    raise exception 'Intent score is calculated automatically and cannot be edited directly.'
      using errcode = 'insufficient_privilege';
  end if;

  return new;
end;
$$;

create trigger leads_protect_scoring
  before update on leads
  for each row execute function app.protect_lead_scoring();

-- ---------------------------------------------------------------------------
-- Persistent AI memory (brief §7.7)
-- ---------------------------------------------------------------------------

/*
 * One row per lead. "Never re-ask a known answer" only works if there is
 * exactly one place the AI checks before asking — a memory table with
 * multiple rows per lead would require merge logic at read time, and merge
 * logic that runs on every turn is where staleness bugs live.
 */
create table lead_memory (
  tenant_id      uuid not null references tenants(id) on delete cascade,
  lead_id        uuid primary key references leads(id) on delete cascade,

  budget         text,
  decision_maker text,
  pain_points    jsonb not null default '[]'::jsonb,
  competitors    jsonb not null default '[]'::jsonb,
  timeline       text,
  products_discussed uuid[] not null default '{}',
  preferences    jsonb not null default '{}'::jsonb,

  -- Rolling AI-maintained summary, regenerated after each conversation rather
  -- than grown unbounded — a memory that just concatenates transcripts forever
  -- eventually exceeds any context window.
  summary        text,

  -- [{key, value, confidence, source_turn_id, recorded_at}] — structured facts
  -- extracted from conversation, so "what does the AI think it knows and from
  -- where" is inspectable rather than buried in prose.
  facts          jsonb not null default '[]'::jsonb,

  updated_at     timestamptz not null default now()
);

create trigger lead_memory_touch
  before update on lead_memory
  for each row execute function app.touch_updated_at();

create trigger lead_memory_freeze_tenant
  before update on lead_memory
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Conversations — the channel-agnostic core
-- ---------------------------------------------------------------------------

create type conv_status as enum ('active', 'completed', 'failed', 'abandoned', 'escalated');
create type conv_direction as enum ('inbound', 'outbound');
create type sentiment_kind as enum
  ('interested', 'neutral', 'happy', 'confused', 'angry', 'busy', 'excited');

create table conversations (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,

  lead_id       uuid references leads(id) on delete set null,
  employee_id   uuid references ai_employees(id) on delete set null,
  campaign_id   uuid,  -- FK added when campaigns land (Phase 6)

  channel       channel_kind not null,
  direction     conv_direction not null,
  status        conv_status not null default 'active',

  /*
   * Sandbox conversations never reach this table — they live in
   * `sandbox_sessions` (migration 0009) precisely so this flag cannot be
   * forgotten. Real conversations are always `is_sandbox = false`; the column
   * exists only so a channel that flips sandbox→live mid-conversation (should
   * never happen, but "never" is not a database constraint) is still legible.
   */
  is_sandbox    boolean not null default false,

  prompt_version_id uuid references prompt_versions(id) on delete set null,

  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  duration_secs int,

  outcome       text,  -- 'demo_booked' | 'not_interested' | 'follow_up' | ...
  intent_score_delta int,
  sentiment_final sentiment_kind,

  escalated_to  uuid references user_profiles(id) on delete set null,
  handoff_summary text,

  provider_ref  text,
  metadata      jsonb not null default '{}'::jsonb,

  created_at    timestamptz not null default now()
);

create index conversations_lead_idx
  on conversations (tenant_id, lead_id, started_at desc);
create index conversations_active_idx
  on conversations (tenant_id, status) where status = 'active';
create index conversations_employee_idx
  on conversations (tenant_id, employee_id, started_at desc);

create trigger conversations_freeze_tenant
  before update on conversations
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Turns
-- ---------------------------------------------------------------------------

create type turn_role as enum ('customer', 'ai', 'human_agent', 'system');

create table conversation_turns (
  id              uuid primary key default extensions.gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  conversation_id uuid not null references conversations(id) on delete cascade,

  seq             int  not null,
  role            turn_role not null,
  content         text,
  audio_url       text,

  was_interrupted boolean not null default false,

  sentiment          sentiment_kind,
  detected_objection text,

  /*
   * Grounding data recorded per turn, not just aggregated.
   *
   * A per-employee grounding rate (brief's trust metric) is only meaningful if
   * every turn's individual assessment is auditable — "why is this employee's
   * rate dropping" needs to be answerable by looking at specific turns, not
   * just a declining number.
   */
  grounding_score     numeric(4,3),
  was_grounded        boolean,
  retrieved_chunk_ids uuid[],

  tool_calls      jsonb not null default '[]'::jsonb,

  -- {stt, retrieval, llm, tts, total} in ms — the voice latency budget
  -- (architecture doc §5) is monitored from exactly this column.
  latency_ms      jsonb not null default '{}'::jsonb,

  tokens_in       int,
  tokens_out      int,

  created_at      timestamptz not null default now(),

  unique (conversation_id, seq)
);

create index conversation_turns_lookup_idx
  on conversation_turns (tenant_id, conversation_id, seq);

-- Turns are an immutable log of what was actually said — including
-- interruptions, which must match what the customer really heard. No update
-- policy is granted in the RLS migration; this constraint is defence in depth.
create trigger conversation_turns_freeze_tenant
  before update on conversation_turns
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Calls (voice channel detail)
-- ---------------------------------------------------------------------------

create table calls (
  id               uuid primary key default extensions.gen_random_uuid(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  conversation_id  uuid references conversations(id) on delete cascade,

  provider         text not null,
  provider_call_id text,
  from_number      text,
  to_number        text,

  status           text not null default 'queued'
                     check (status in
                       ('queued', 'ringing', 'connected', 'completed', 'failed',
                        'no_answer', 'voicemail')),

  is_voicemail     boolean not null default false,

  recording_url    text,
  recording_consent_given boolean,
  consent_disclosure_played boolean not null default false,

  answered_at      timestamptz,
  ended_at         timestamptz,
  billable_secs    int,
  hangup_cause     text,

  created_at       timestamptz not null default now()
);

create index calls_tenant_idx on calls (tenant_id, created_at desc);
create index calls_conversation_idx on calls (conversation_id);

-- ---------------------------------------------------------------------------
-- Messages (WhatsApp / Email / SMS channel detail)
-- ---------------------------------------------------------------------------

create table messages (
  id              uuid primary key default extensions.gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  conversation_id uuid references conversations(id) on delete cascade,
  lead_id         uuid references leads(id) on delete cascade,

  channel         channel_kind not null,
  direction       conv_direction not null,
  template_id     uuid references message_templates(id) on delete set null,

  subject         text,
  body            text,

  status          text not null default 'queued'
                    check (status in
                      ('queued', 'sent', 'delivered', 'read', 'failed', 'blocked')),
  failure_reason  text,
  provider_ref    text,

  /*
   * Sandbox is a per-message flag here (unlike conversations, which route
   * sandbox activity to a wholly separate table) because messages sit
   * downstream of the outbound guard, which already returns `sandbox: true`
   * for a channel in testing mode — the flag records that decision rather
   * than gatekeeping again.
   */
  is_sandbox      boolean not null default false,

  -- WhatsApp 24h free-form window (architecture doc §8).
  session_window_expires_at timestamptz,

  sent_at         timestamptz,
  delivered_at    timestamptz,
  read_at         timestamptz,

  created_at      timestamptz not null default now()
);

create index messages_lead_idx on messages (tenant_id, lead_id, created_at desc);
create index messages_conversation_idx on messages (conversation_id);
create index messages_status_idx on messages (tenant_id, status)
  where status in ('queued', 'failed');
