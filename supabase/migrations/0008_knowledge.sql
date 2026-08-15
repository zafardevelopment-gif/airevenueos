-- 0008_knowledge
--
-- Knowledge base: documents, chunks, embeddings, crawl jobs, retrieval.
--
-- Embeddings live in the same database as the RLS policies that protect them.
-- That is a security decision, not a convenience one: a separate vector store
-- would require reimplementing tenant isolation in a second system, and a
-- retrieval leak is worse than a table leak — it surfaces one tenant's pricing
-- inside another tenant's sales conversation.

create type doc_source as enum
  ('upload', 'website_crawl', 'product', 'manual_faq', 'youtube');

create type doc_status as enum
  ('queued', 'extracting', 'embedding', 'indexed', 'failed');

create table kb_documents (
  id            uuid primary key default extensions.gen_random_uuid(),
  tenant_id     uuid not null references tenants(id) on delete cascade,

  title         text not null,
  source        doc_source not null,
  source_url    text,
  storage_path  text,           -- Supabase Storage key
  mime_type     text,
  byte_size     bigint,

  status        doc_status not null default 'queued',
  error_message text,

  /*
   * Versioning. A re-upload creates a new row pointing at the old one rather
   * than mutating it, so a conversation can always be traced back to the exact
   * document text the AI saw — necessary when a customer disputes a quoted price.
   */
  version       int not null default 1,
  supersedes_id uuid references kb_documents(id) on delete set null,

  -- Content hash. Re-indexing an unchanged file wastes embedding spend, which
  -- is metered per tenant.
  checksum      text,

  product_id    uuid,           -- FK added in 0009, after products exists
  chunk_count   int not null default 0,

  indexed_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create index kb_documents_tenant_idx on kb_documents(tenant_id, status)
  where deleted_at is null;
create index kb_documents_checksum_idx on kb_documents(tenant_id, checksum)
  where checksum is not null and deleted_at is null;

create trigger kb_documents_touch
  before update on kb_documents
  for each row execute function app.touch_updated_at();

create trigger kb_documents_freeze_tenant
  before update on kb_documents
  for each row execute function app.freeze_tenant_id();

-- ---------------------------------------------------------------------------
-- Chunks
-- ---------------------------------------------------------------------------

create table kb_chunks (
  id          uuid primary key default extensions.gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  document_id uuid not null references kb_documents(id) on delete cascade,

  chunk_index int  not null,
  content     text not null,
  token_count int,

  -- 1536 dimensions = OpenAI text-embedding-3-small. Changing model means a
  -- new column and a re-index, not an in-place alter.
  embedding   extensions.vector(1536),

  -- {page, heading, section, url} — lets the UI cite a source precisely rather
  -- than saying "somewhere in this 40-page PDF".
  metadata    jsonb not null default '{}'::jsonb,

  created_at  timestamptz not null default now(),

  unique (document_id, chunk_index)
);

/*
 * Index order matters for isolation.
 *
 * The tenant index exists so the planner can filter by tenant BEFORE the ANN
 * scan. An HNSW search that ranks across all tenants and filters afterwards
 * would both leak timing information and silently return fewer than `limit`
 * results — the retrieval equivalent of an off-by-one that nobody notices.
 */
create index kb_chunks_tenant_idx on kb_chunks(tenant_id);
create index kb_chunks_document_idx on kb_chunks(document_id);

create index kb_chunks_embedding_idx on kb_chunks
  using hnsw (embedding extensions.vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- Lexical half of hybrid retrieval.
create index kb_chunks_fts_idx on kb_chunks
  using gin (to_tsvector('english', content));

comment on index kb_chunks_fts_idx is
  'Pure vector search is weak on exact-match queries — SKUs, plan names, '
  'prices — which are exactly what a sales AI is asked about most. Hybrid '
  'retrieval fuses this with ANN results.';

-- Keep the denormalized count honest.
create or replace function app.sync_chunk_count()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.kb_documents d
  set chunk_count = (
    select count(*) from public.kb_chunks c where c.document_id = d.id
  )
  where d.id = coalesce(new.document_id, old.document_id);

  return coalesce(new, old);
end;
$$;

create trigger kb_chunks_count_sync
  after insert or delete on kb_chunks
  for each row execute function app.sync_chunk_count();

-- ---------------------------------------------------------------------------
-- Website crawl jobs
-- ---------------------------------------------------------------------------

create table crawl_jobs (
  id               uuid primary key default extensions.gen_random_uuid(),
  tenant_id        uuid not null references tenants(id) on delete cascade,

  root_url         text not null,
  max_pages        int  not null default 50  check (max_pages between 1 and 500),
  max_depth        int  not null default 3   check (max_depth between 1 and 6),

  status           text not null default 'queued'
                     check (status in ('queued', 'running', 'completed', 'failed', 'cancelled')),

  pages_found      int not null default 0,
  pages_indexed    int not null default 0,
  pages_skipped    int not null default 0,

  -- Crawling a site that asked us not to would be both rude and a legal risk.
  robots_respected boolean not null default true,

  error_message    text,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz not null default now()
);

create index crawl_jobs_tenant_idx on crawl_jobs(tenant_id, status);

-- ---------------------------------------------------------------------------
-- FAQs
-- ---------------------------------------------------------------------------

create table kb_faqs (
  id           uuid primary key default extensions.gen_random_uuid(),
  tenant_id    uuid not null references tenants(id) on delete cascade,
  product_id   uuid,
  question     text not null,
  answer       text not null,

  -- AI-generated FAQs are drafts until a human approves them. The brief is
  -- explicit that a customer reviews generated assets before activation, and
  -- an unreviewed AI answer about refund policy is a liability.
  is_approved  boolean not null default false,
  source       text not null default 'ai_generated'
                 check (source in ('ai_generated', 'human', 'imported')),
  document_id  uuid references kb_documents(id) on delete set null,

  sort_order   int not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);

create index kb_faqs_tenant_idx on kb_faqs(tenant_id, is_approved)
  where deleted_at is null;

create trigger kb_faqs_touch
  before update on kb_faqs
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Hybrid retrieval
-- ---------------------------------------------------------------------------

/*
 * Vector similarity + BM25 lexical, fused with Reciprocal Rank Fusion.
 *
 * RRF (score = Σ 1/(k + rank)) is used rather than weighted score blending
 * because cosine distance and ts_rank are on incomparable scales — any fixed
 * weighting between them is arbitrary and drifts as the corpus changes. RRF
 * only needs the ranks, so it is stable without tuning.
 *
 * `p_tenant_id` is applied inside both CTEs, before ranking. This is the
 * single most important line in the file: it is what stops one tenant's
 * documents surfacing in another's conversation.
 */
create or replace function app.search_kb(
  p_tenant_id  uuid,
  p_query      text,
  p_embedding  extensions.vector(1536),
  p_limit      int default 8,
  p_product_id uuid default null
)
returns table (
  chunk_id    uuid,
  document_id uuid,
  title       text,
  content     text,
  metadata    jsonb,
  score       double precision,
  similarity  double precision
)
language sql
stable
security definer
set search_path = ''
as $$
  with vector_hits as (
    select
      c.id, c.document_id, c.content, c.metadata,
      1 - (c.embedding operator(extensions.<=>) p_embedding) as similarity,
      row_number() over (
        order by c.embedding operator(extensions.<=>) p_embedding
      ) as rank
    from public.kb_chunks c
    join public.kb_documents d on d.id = c.document_id
    where c.tenant_id = p_tenant_id            -- isolation BEFORE ranking
      and d.deleted_at is null
      and d.status = 'indexed'
      and (p_product_id is null or d.product_id = p_product_id)
      and c.embedding is not null
    order by c.embedding operator(extensions.<=>) p_embedding
    limit 40
  ),
  lexical_hits as (
    select
      c.id, c.document_id, c.content, c.metadata,
      row_number() over (
        order by ts_rank(
          to_tsvector('english', c.content),
          plainto_tsquery('english', p_query)
        ) desc
      ) as rank
    from public.kb_chunks c
    join public.kb_documents d on d.id = c.document_id
    where c.tenant_id = p_tenant_id            -- isolation BEFORE ranking
      and d.deleted_at is null
      and d.status = 'indexed'
      and (p_product_id is null or d.product_id = p_product_id)
      and to_tsvector('english', c.content) @@ plainto_tsquery('english', p_query)
    limit 40
  ),
  fused as (
    select
      coalesce(v.id, l.id)                   as chunk_id,
      coalesce(v.document_id, l.document_id)  as document_id,
      coalesce(v.content, l.content)          as content,
      coalesce(v.metadata, l.metadata)        as metadata,
      coalesce(v.similarity, 0)               as similarity,
      -- k = 60, the value from the original RRF paper; it damps the influence
      -- of any single ranker's top hit.
      coalesce(1.0 / (60 + v.rank), 0)
        + coalesce(1.0 / (60 + l.rank), 0)    as score
    from vector_hits v
    full outer join lexical_hits l on v.id = l.id
  )
  select
    f.chunk_id, f.document_id, d.title, f.content, f.metadata,
    f.score::double precision, f.similarity::double precision
  from fused f
  join public.kb_documents d on d.id = f.document_id
  order by f.score desc
  limit p_limit;
$$;

grant execute on function
  app.search_kb(uuid, text, extensions.vector, int, uuid) to authenticated;

comment on function app.search_kb is
  'Hybrid retrieval with tenant isolation applied inside each ranking CTE. '
  'Returns `similarity` separately from `score` so callers can apply the '
  'grounding confidence threshold to raw cosine similarity rather than to the '
  'fused rank, which is not calibrated.';
