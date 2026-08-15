-- 0018_vault_hardening
--
-- Phase 9: real Supabase Vault integration for every `secret_ref` column,
-- plus the schema Phase 9's screens need — API keys, outbound webhooks,
-- notification preferences, announcements, and the platform-wide
-- provider_configs table (docs/architecture/02-database-schema.md §11).

-- ---------------------------------------------------------------------------
-- Vault
-- ---------------------------------------------------------------------------

/*
 * Supabase Vault — pgsodium-backed, part of the Supabase Postgres image, no
 * external account or network dependency. This closes the "secret_ref is
 * just a text column pointing nowhere" gap flagged since migration 0007:
 * every `secret_ref` value from here on IS a real `vault.secrets.id`, and
 * decryption requires calling `app.vault_read_secret`, which is
 * `security definer` and revoked from `authenticated`/`anon` — a tenant
 * (or a compromised RLS policy) can read the *reference* to its own secret
 * but can never decrypt it directly; only service-role code paths can.
 */
create extension if not exists "supabase_vault" cascade;

/*
 * Writes (or overwrites) a secret and returns its vault id — the value to
 * store in a `secret_ref` column. Overwriting rather than inserting a new
 * row when `p_existing_id` is given keeps one vault entry per channel
 * across credential rotations, rather than accumulating orphaned secrets.
 */
create or replace function app.vault_store_secret(
  p_secret     text,
  p_name       text,
  p_existing_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_existing_id is not null then
    perform vault.update_secret(p_existing_id, p_secret);
    return p_existing_id;
  end if;

  select vault.create_secret(p_secret, p_name) into v_id;
  return v_id;
end;
$$;

revoke execute on function app.vault_store_secret(text, text, uuid) from authenticated, anon;

create or replace function app.vault_read_secret(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where id = p_id;

  return v_secret;
end;
$$;

revoke execute on function app.vault_read_secret(uuid) from authenticated, anon;

create or replace function app.vault_delete_secret(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = p_id;
end;
$$;

revoke execute on function app.vault_delete_secret(uuid) from authenticated, anon;

-- ---------------------------------------------------------------------------
-- Migrate existing secret_ref columns from a bare text placeholder to a
-- real vault.secrets id
-- ---------------------------------------------------------------------------

/*
 * `channels.secret_ref` and `calendar_connections.secret_ref` predate the
 * vault (migrations 0007 and 0016) and were always documented as "a
 * reference into the secrets vault, never a raw credential" — but nothing
 * enforced that shape. No row in either table has ever been populated (no
 * OAuth/channel-connect flow writes to them yet, per Phase 4/5/7 gaps), so
 * this is a type change, not a data migration.
 */
do $$
begin
  if exists (select 1 from channels where secret_ref is not null) then
    raise exception
      'channels.secret_ref has non-null values — this migration assumes none exist yet and would silently discard them. Write a real data migration instead of casting to null.';
  end if;

  if exists (select 1 from calendar_connections where secret_ref is not null) then
    raise exception
      'calendar_connections.secret_ref has non-null values — this migration assumes none exist yet and would silently discard them. Write a real data migration instead of casting to null.';
  end if;
end $$;

alter table channels alter column secret_ref type uuid using null;
alter table calendar_connections alter column secret_ref type uuid using null;

-- ---------------------------------------------------------------------------
-- Provider configs (platform + per-tenant overrides)
-- ---------------------------------------------------------------------------

/*
 * Backs screen 64 ("AI model & provider configuration") and formalizes the
 * `ProviderConfigLoader` contract `packages/providers/src/resolver.ts`
 * already expects a caller to implement. `tenant_id = null` is a
 * platform-wide default; a tenant-specific row overrides it for that one
 * category — exactly the "tenant override → plan default → platform
 * default" order the resolver's own doc comment describes.
 */
create table provider_configs (
  id          uuid primary key default extensions.gen_random_uuid(),
  tenant_id   uuid references tenants(id) on delete cascade,
  category    text not null check (category in
                ('llm', 'embedding', 'stt', 'tts', 'telephony', 'whatsapp', 'email', 'payments')),
  provider    text not null,
  model       text,
  config      jsonb not null default '{}'::jsonb,
  secret_ref  uuid,
  is_active   boolean not null default true,
  priority    int not null default 0,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  unique nulls not distinct (tenant_id, category, provider)
);

create index provider_configs_lookup_idx on provider_configs(tenant_id, category, is_active);

create trigger provider_configs_touch
  before update on provider_configs
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- API keys (screen 58)
-- ---------------------------------------------------------------------------

/*
 * `key_hash` is an argon2 hash, never the raw key — the raw key is shown to
 * the user exactly once at creation time and never persisted anywhere.
 * `key_prefix` (e.g. "arvo_live_a1b2") is what the UI shows afterward so a
 * tenant can tell keys apart without the platform ever being able to show
 * the full key again, matching how GitHub/Stripe personal access tokens work.
 */
create table api_keys (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,

  name          text not null check (length(trim(name)) between 1 and 100),
  key_prefix    text not null,
  key_hash      text not null,
  scopes        text[] not null default '{}',

  last_used_at  timestamptz,
  expires_at    timestamptz,
  revoked_at    timestamptz,

  created_by    uuid references user_profiles(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index api_keys_tenant_idx on api_keys(tenant_id) where revoked_at is null;
create unique index api_keys_prefix_idx on api_keys(key_prefix);

-- ---------------------------------------------------------------------------
-- Outbound webhook endpoints (screen 58)
-- ---------------------------------------------------------------------------

/*
 * Tenant-registered receivers for platform events (lead created, deal won,
 * etc.) — the OUTBOUND counterpart to the inbound provider webhooks
 * (apps/web/src/app/api/webhooks/{whatsapp,email,razorpay,stripe}). Delivery
 * and retry logic is a worker job this migration does not build — see
 * docs/PHASE-9-SUMMARY.md for the honest gap. `secret_ref` (a vault id, not
 * a raw HMAC secret) is what a delivery job would sign the payload with, so
 * the receiving tenant can verify authenticity.
 */
create table webhook_endpoints (
  id              uuid primary key default extensions.gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,

  url             text not null check (url ~ '^https://'),
  events          text[] not null default '{}',
  secret_ref      uuid not null,
  is_active       boolean not null default true,

  failure_count   int not null default 0,
  last_success_at timestamptz,
  last_failure_at timestamptz,

  created_at      timestamptz not null default now()
);

create index webhook_endpoints_tenant_idx on webhook_endpoints(tenant_id) where is_active;

-- ---------------------------------------------------------------------------
-- Notification preferences (screen 57)
-- ---------------------------------------------------------------------------

/*
 * Per-user, per-kind opt-in — one row per (user, kind). Absence of a row
 * means "use the default" (in-app on, email off), so a new notification
 * `kind` introduced later does not require backfilling a preference row for
 * every existing user before it can fire.
 */
create table notification_preferences (
  user_id     uuid not null references user_profiles(id) on delete cascade,
  kind        text not null,

  in_app      boolean not null default true,
  email       boolean not null default false,

  updated_at  timestamptz not null default now(),

  primary key (user_id, kind)
);

create trigger notification_preferences_touch
  before update on notification_preferences
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Prompt template library (screen 65)
-- ---------------------------------------------------------------------------

/*
 * Per-industry starting-point prompts a platform admin curates. NOT what
 * `generateOnboardingAssets` (packages/core/src/onboarding/generation.ts)
 * uses today — that path always calls the LLM fresh per tenant, by design,
 * so onboarding content is not identical across every tenant in the same
 * industry. This table is the library a future onboarding revision could
 * seed from or fall back to; it has no consumer yet, which is an honest gap
 * (see docs/PHASE-9-SUMMARY.md), not a broken integration.
 */
create table prompt_templates (
  id                 uuid primary key default extensions.gen_random_uuid(),
  industry           text not null,
  name               text not null check (length(trim(name)) between 1 and 150),

  system_prompt      text not null,
  greeting           text,
  objection_playbook jsonb not null default '{}'::jsonb,

  is_active          boolean not null default true,
  created_by         uuid references user_profiles(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index prompt_templates_industry_idx on prompt_templates(industry, is_active);

create trigger prompt_templates_touch
  before update on prompt_templates
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Announcements (screen 68)
-- ---------------------------------------------------------------------------

/*
 * Platform-wide broadcast, written only by platform admins. `audience` is a
 * jsonb filter ({plan_ids: [...], industries: [...]}) rather than a join
 * table — Phase 9 scope does not need audience analytics, only "does this
 * announcement apply to this tenant," which a jsonb containment check
 * answers without a schema migration every time targeting criteria change.
 */
create table announcements (
  id          uuid primary key default extensions.gen_random_uuid(),

  title       text not null check (length(trim(title)) between 1 and 200),
  body        text not null,
  severity    text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  audience    jsonb not null default '{}'::jsonb,

  starts_at   timestamptz,
  ends_at     timestamptz,

  created_by  uuid references user_profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

-- provider_configs: platform defaults (tenant_id null) readable by everyone,
-- writable only by platform admins; a tenant override row is readable/
-- writable only by that tenant's owner/admin, never another tenant's.
alter table provider_configs enable row level security;
alter table provider_configs force  row level security;

create policy provider_configs_select on provider_configs for select to authenticated
  using (
    tenant_id is null
    or tenant_id = app.current_tenant_id()
    or (app.is_platform_admin() and not app.is_impersonating())
  );

create policy provider_configs_write_platform on provider_configs for all to authenticated
  using (tenant_id is null and app.is_platform_admin() and not app.is_impersonating())
  with check (tenant_id is null and app.is_platform_admin() and not app.is_impersonating());

create policy provider_configs_write_tenant on provider_configs for all to authenticated
  using (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'))
  with check (tenant_id = app.current_tenant_id() and app.has_role('owner', 'admin'));

select app.apply_tenant_policies('api_keys', array['owner', 'admin']);
select app.apply_tenant_policies('webhook_endpoints', array['owner', 'admin']);

-- Notification preferences: a user manages only their own.
alter table notification_preferences enable row level security;
alter table notification_preferences force  row level security;

create policy notification_preferences_own on notification_preferences for all to authenticated
  using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

-- prompt_templates: platform-wide, same shape as plans — readable by every
-- tenant (used to preview/select a starting template), writable only by
-- platform admins.
alter table prompt_templates enable row level security;
alter table prompt_templates force  row level security;

create policy prompt_templates_select on prompt_templates for select to authenticated using (true);

create policy prompt_templates_write on prompt_templates for all to authenticated
  using (app.is_platform_admin() and not app.is_impersonating())
  with check (app.is_platform_admin() and not app.is_impersonating());

-- Announcements: readable by every authenticated user (the audience filter is
-- applied in the application layer, not RLS, since "does this apply to me" needs
-- the reader's plan/industry, which RLS has no simple way to join against a
-- jsonb filter); writable only by platform admins.
alter table announcements enable row level security;
alter table announcements force  row level security;

create policy announcements_select on announcements for select to authenticated using (true);

create policy announcements_write on announcements for all to authenticated
  using (app.is_platform_admin() and not app.is_impersonating())
  with check (app.is_platform_admin() and not app.is_impersonating());

-- ---------------------------------------------------------------------------
-- RLS coverage assertion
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
