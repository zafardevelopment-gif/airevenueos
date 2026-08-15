-- 0001_extensions
-- Postgres extensions required across the platform.

create extension if not exists "pgcrypto"  with schema extensions;  -- gen_random_uuid
create extension if not exists "citext"    with schema extensions;  -- case-insensitive email
create extension if not exists "pg_trgm"   with schema extensions;  -- fuzzy lead dedupe
create extension if not exists "vector"    with schema extensions;  -- pgvector, Phase 2

comment on extension "vector" is
  'Knowledge base embeddings live in the same database as the RLS policies that '
  'protect them, so retrieval is tenant-isolated by the same mechanism as all '
  'other data. See docs/architecture/01-system-architecture.md §3.4.';
