-- 0007_channels_compliance
--
-- Channels and the compliance records that gate them.
--
-- The central idea, taken from the setup guide: approvals are ASYNCHRONOUS and
-- outside our control. Meta business verification takes 1–3 days, DLT
-- registration 1–2 days, DNS propagation up to 24 hours. A product that blocks
-- on them cannot honestly claim a 30-minute setup.
--
-- So each channel carries its own independent state. A tenant can be live on
-- email while WhatsApp waits on Meta and voice waits on DLT — and can test all
-- three in sandbox from minute one.

create type channel_kind  as enum ('voice', 'whatsapp', 'email', 'sms');
create type channel_state as enum
  ('sandbox', 'pending_approval', 'live', 'rejected', 'suspended');

create table channels (
  id           uuid primary key default extensions.gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  kind         channel_kind  not null,
  state        channel_state not null default 'sandbox',

  identifier   text,          -- phone number in E.164, or sending domain
  provider     text,          -- 'exotel' | 'meta_cloud' | 'resend'
  provider_ref text,          -- external id at the provider

  /*
   * Reference into the secrets vault — NEVER a raw credential.
   *
   * Per-tenant channel credentials in a database column would mean one SQL
   * injection or one careless backup export leaks every customer's telephony
   * and messaging accounts.
   */
  secret_ref   text,

  config       jsonb not null default '{}'::jsonb,
  state_reason text,           -- rejection reason, surfaced verbatim in the UI

  verified_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  unique (tenant_id, kind, identifier)
);

create index channels_tenant_idx on channels(tenant_id, kind, state);

create trigger channels_touch
  before update on channels
  for each row execute function app.touch_updated_at();

create trigger channels_freeze_tenant
  before update on channels
  for each row execute function app.freeze_tenant_id();

comment on column channels.state is
  'sandbox → pending_approval → live. Each channel advances independently so a '
  'tenant is never blocked by one provider''s approval queue.';

-- ---------------------------------------------------------------------------
-- Channel state transitions
-- ---------------------------------------------------------------------------

/*
 * Going live is not a simple UPDATE.
 *
 * This function is the only path to `live`, and it re-checks the requirements
 * server-side. A UI checkbox is a convenience; this is the actual gate. Every
 * transition is audited because "who put this channel live and when" is a
 * question that gets asked after an incident.
 */
create or replace function app.set_channel_state(
  p_channel_id uuid,
  p_state      channel_state,
  p_reason     text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_channel  record;
  v_ready    boolean;
  v_detail   text;
begin
  select * into v_channel from public.channels where id = p_channel_id;

  if not found then
    raise exception 'That channel does not exist.' using errcode = 'no_data_found';
  end if;

  -- Tenant admins act on their own channels; platform admins act on any.
  if not (
    (v_channel.tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'))
    or (app.is_platform_admin() and not app.is_impersonating())
  ) then
    raise exception 'You do not have permission to change this channel.'
      using errcode = 'insufficient_privilege';
  end if;

  if p_state = 'live' then
    select ready, detail into v_ready, v_detail
    from app.channel_readiness(p_channel_id);

    if not v_ready then
      raise exception 'This channel is not ready to go live: %', v_detail
        using errcode = 'check_violation';
    end if;
  end if;

  update public.channels
  set state        = p_state,
      state_reason = p_reason,
      verified_at  = case when p_state = 'live' then now() else verified_at end
  where id = p_channel_id;

  insert into public.audit_logs
    (tenant_id, actor_user_id, action, resource_type, resource_id, reason,
     before_state, after_state)
  values
    (v_channel.tenant_id, app.current_user_id(), 'channel.state_changed',
     'channel', p_channel_id, p_reason,
     jsonb_build_object('state', v_channel.state),
     jsonb_build_object('state', p_state));
end;
$$;

grant execute on function app.set_channel_state(uuid, channel_state, text) to authenticated;

-- ---------------------------------------------------------------------------
-- WhatsApp / SMS message templates (Meta approval lifecycle)
-- ---------------------------------------------------------------------------

create type template_status as enum
  ('draft', 'submitted', 'approved', 'rejected', 'paused');

create table message_templates (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  channel_id    uuid references channels(id) on delete cascade,

  name          text not null check (name ~ '^[a-z0-9_]{1,60}$'),
  category      text not null check (category in ('utility', 'marketing', 'authentication')),
  language      text not null default 'en',
  body          text not null,
  variables     jsonb not null default '[]'::jsonb,

  status        template_status not null default 'draft',
  provider_ref  text,
  reject_reason text,

  submitted_at  timestamptz,
  approved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  unique (tenant_id, name, language)
);

create index message_templates_tenant_idx on message_templates(tenant_id, status);

create trigger message_templates_touch
  before update on message_templates
  for each row execute function app.touch_updated_at();

comment on table message_templates is
  'Meta rejects templates that are a bare URL or phone number with no context, '
  'or whose display name does not match the registered business. The UI lints '
  'for both before submission — see the setup guide troubleshooting section.';

-- ---------------------------------------------------------------------------
-- India DLT registration (TRAI)
-- ---------------------------------------------------------------------------

create table dlt_registrations (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  entity_id     text,
  header_id     text,
  operator      text,
  status        text not null default 'pending'
                  check (status in ('pending', 'submitted', 'approved', 'rejected')),
  documents     jsonb not null default '[]'::jsonb,
  submitted_at  timestamptz,
  approved_at   timestamptz,
  reject_reason text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index dlt_registrations_tenant_idx on dlt_registrations(tenant_id);

create trigger dlt_registrations_touch
  before update on dlt_registrations
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Consent
-- ---------------------------------------------------------------------------

create type consent_basis as enum
  ('explicit_optin', 'contract', 'legitimate_interest', 'imported_declared');

/*
 * Append-only consent history.
 *
 * Never updated — a withdrawal is a new row with `granted = false`. Under DPDP
 * and GDPR the question is "what was the consent state on the day you
 * contacted them", and an UPDATE destroys the ability to answer that.
 *
 * `lead_id` has no FK because `leads` arrives in Phase 3. Added there.
 */
create table consent_records (
  id          uuid primary key default extensions.gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  lead_id     uuid not null,
  channel     channel_kind not null,
  granted     boolean not null,
  basis       consent_basis not null,
  source      text not null,   -- 'webform:/contact' | 'csv:leads_q3.csv'
  evidence    jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);

create index consent_records_lookup_idx
  on consent_records(tenant_id, lead_id, channel, captured_at desc);

-- ---------------------------------------------------------------------------
-- DND scrubbing (India National Do Not Disturb registry)
-- ---------------------------------------------------------------------------

create table dnd_scrub_log (
  id             uuid primary key default extensions.gen_random_uuid(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  phone_e164     text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  is_dnd         boolean not null,
  checked_at     timestamptz not null default now(),
  provider_ref   text,
  -- Results are cached, not permanent: a number can be added to the registry
  -- at any time, so a stale "not DND" result must expire and be re-checked.
  ttl_expires_at timestamptz not null
);

create index dnd_scrub_lookup_idx
  on dnd_scrub_log(tenant_id, phone_e164, checked_at desc);

-- ---------------------------------------------------------------------------
-- DPDP / GDPR data subject requests
-- ---------------------------------------------------------------------------

create table data_requests (
  id           uuid primary key default extensions.gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  subject_type text not null check (subject_type in ('lead', 'user')),
  subject_id   uuid,
  kind         text not null check (kind in ('export', 'delete')),
  status       text not null default 'pending'
                 check (status in ('pending', 'processing', 'completed', 'failed')),
  requested_by uuid references user_profiles(id) on delete set null,
  artifact_url text,
  error_message text,
  completed_at timestamptz,
  created_at   timestamptz not null default now()
);

create index data_requests_tenant_idx on data_requests(tenant_id, status);

-- ---------------------------------------------------------------------------
-- Channel readiness
-- ---------------------------------------------------------------------------

/*
 * Answers "can this channel go live yet, and if not, what is missing".
 *
 * One function serves both the compliance checklist UI and the `set_channel_state`
 * gate, so the screen can never show green while the transition would refuse —
 * a class of bug that erodes trust in exactly the screen that most needs it.
 */
create or replace function app.channel_readiness(p_channel_id uuid)
returns table (ready boolean, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_channel  record;
  v_missing  text[] := '{}';
begin
  select * into v_channel from public.channels where id = p_channel_id;

  if not found then
    return query select false, 'Channel not found'::text;
    return;
  end if;

  if v_channel.identifier is null then
    v_missing := v_missing || 'a number or domain';
  end if;

  if v_channel.kind = 'email' then
    -- SPF, DKIM and DMARC are verified by the worker and recorded in config.
    if coalesce((v_channel.config ->> 'spf_verified')::boolean, false) is false then
      v_missing := v_missing || 'SPF record';
    end if;
    if coalesce((v_channel.config ->> 'dkim_verified')::boolean, false) is false then
      v_missing := v_missing || 'DKIM record';
    end if;
    if coalesce((v_channel.config ->> 'dmarc_verified')::boolean, false) is false then
      v_missing := v_missing || 'DMARC record';
    end if;

  elsif v_channel.kind = 'whatsapp' then
    if coalesce((v_channel.config ->> 'business_verified')::boolean, false) is false then
      v_missing := v_missing || 'Meta business verification';
    end if;
    if not exists (
      select 1 from public.message_templates t
      where t.tenant_id = v_channel.tenant_id and t.status = 'approved'
    ) then
      v_missing := v_missing || 'at least one approved template';
    end if;

  elsif v_channel.kind in ('voice', 'sms') then
    -- DLT is India-specific. Other countries have their own regimes; gating a
    -- US tenant on an Indian registration would be nonsense.
    if exists (
      select 1 from public.tenants t
      where t.id = v_channel.tenant_id and t.country = 'IN'
    ) and not exists (
      select 1 from public.dlt_registrations d
      where d.tenant_id = v_channel.tenant_id and d.status = 'approved'
    ) then
      v_missing := v_missing || 'DLT registration';
    end if;

    if v_channel.kind = 'voice'
       and v_channel.config ->> 'calling_hours' is null then
      v_missing := v_missing || 'calling hours';
    end if;
  end if;

  if array_length(v_missing, 1) is null then
    return query select true, 'Ready to go live'::text;
  else
    return query select false,
      'Still needed: ' || array_to_string(v_missing, ', ');
  end if;
end;
$$;

grant execute on function app.channel_readiness(uuid) to authenticated;
