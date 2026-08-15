# Phase 2 — Onboarding & Knowledge Base · Complete

**Verification:** `typecheck` 7/7 packages · `lint` clean · `next build` 25 routes · **84 unit tests passing**.

---

## What was built

### Migrations 0007–0010 (17 new tables)

| Migration | Contents |
|---|---|
| `0007_channels_compliance` | `channels`, `message_templates`, `dlt_registrations`, `consent_records`, `dnd_scrub_log`, `data_requests` + `channel_readiness()` + `set_channel_state()` |
| `0008_knowledge` | `kb_documents`, `kb_chunks` (pgvector + HNSW + GIN), `crawl_jobs`, `kb_faqs` + `search_kb()` hybrid retrieval |
| `0009_products_employees` | `products`, `ai_employees`, `employee_products`, `prompt_versions`, `sandbox_sessions` + `publish_prompt_version()` |
| `0010_rls_phase2` | RLS for all 17 tables, Storage bucket policies, re-run of the RLS assertion |

### `packages/providers` (new)
LLM and embedding interfaces, OpenAI adapter, and a resolver doing tenant override → plan default → platform default. The OpenAI SDK is imported in exactly one file.

### `packages/core` — four modules, 84 tests

| Module | Tests | What it owns |
|---|---:|---|
| `knowledge/chunking` | 13 | Recursive structural splitting, heading preservation, overlap |
| `knowledge/retrieval` | 20 | Grounding threshold, claim verification, prompt assembly |
| `compliance/outbound-guard` | 32 | The single chokepoint every send passes through |
| `onboarding/generation` | 19 | Asset generation, schema validation, Meta template linting |

### Screens (10 new)
Knowledge library · document detail · crawl manager · FAQ manager · products list · product new/edit · compliance centre · sandbox · plus dashboard and nav updates.

---

## Three decisions worth explaining

**Hybrid retrieval, not pure vector.** Pure ANN search is notably weak on exact-match queries — SKUs, plan names, prices — which are precisely what a sales AI gets asked most. `search_kb()` fuses vector and BM25 results with Reciprocal Rank Fusion. RRF rather than weighted blending because cosine distance and `ts_rank` are on incomparable scales, so any fixed weighting is arbitrary and drifts as the corpus grows.

**Tenant filter inside both ranking CTEs.** The single most important line in `0008`. Filtering after an ANN scan would both leak timing information and silently return fewer than `limit` results.

**The grounding threshold applies to raw cosine similarity, never the fused score.** RRF scores depend on how many rankers matched, so a threshold on them would *tighten as a knowledge base grew* — exactly backwards.

---

## Bugs found by tests

Two in chunking, both real, both caught before shipping:

1. **Sections were labelled with the *following* heading.** `flush()` read `currentHeading` at flush time, but a heading block advances it immediately while the buffer still belongs to the previous section. Every chunk was attributed to the wrong topic. Fixed with a separate `bufferHeading`.

2. **`mergeUndersized` undid the heading splits.** Two short sections under different headings were merged back together, producing an embedding sitting between both topics and ranking well for neither. Merging now stops at heading boundaries.

Neither would have surfaced as an error — just quietly worse retrieval, blamed on "the AI".

Also fixed: `clientEnv` was parsed eagerly at module load, so importing any constant from `@arvo/config` triggered full env validation and broke unit tests. Now lazy via a Proxy.

---

## Security notes

**SSRF guard on the crawler.** A crawler that fetches any user-supplied URL is an SSRF primitive. `assertPublicHost` rejects loopback, link-local and RFC1918 addresses before a job is queued.

**Consent records are append-only.** No UPDATE or DELETE policy exists. A withdrawal is a new row — under DPDP and GDPR the question is "what was the consent state on the day you contacted them", and an UPDATE destroys the ability to answer it.

**DND scrub log is read-only to clients.** A tenant that could edit its own scrub log could mark a DND number clean and then lawfully call it.

**`kb_chunks` is read-only to clients.** Client-writable chunks would be a prompt-injection surface with no upside.

**Storage keyed by tenant.** Object paths are `<tenant_id>/<document_id>/<file>` with RLS on the first path segment — without it the bucket would be a hole straight through the tenancy model.

---

## Shortcuts taken

1. **The worker plane does not exist yet.** Uploads and crawls create rows in `queued` and nothing processes them. Extraction, embedding and crawling are all written and tested in `packages/core`, but the container that runs them arrives in Phase 3. **Documents will sit at "queued" until then.**

2. **`extraction.ts` defines adapters but has no parser bindings.** `pdf-parse`, `mammoth` and `xlsx` get wired in the worker — `packages/core` stays dependency-free by design.

3. **The onboarding wizard is still the Phase 1 placeholder.** Its nine steps are listed and routable, but the forms are not built. Every underlying capability now exists; assembling them into the guided flow is remaining work.

4. **Sandbox needs `OPENAI_API_KEY`.** Without it the resolver throws a clear error rather than failing silently.

5. **No OCR.** Scanned PDFs fail with a specific message telling the customer why, rather than indexing nothing and looking successful.

6. **Employees show as idle on the Shift Board.** Live status needs the Phase 3 conversation engine. Inventing "on call" states would make the product's signature element a lie on day one.

---

## What Phase 3 needs first

The worker plane, before anything else — without it the knowledge base cannot leave `queued`, which blocks the sandbox from being genuinely useful. Then the conversation engine (`packages/core/src/conversation/`), which is where the retrieval, grounding and guard modules built here finally connect to a real channel.
