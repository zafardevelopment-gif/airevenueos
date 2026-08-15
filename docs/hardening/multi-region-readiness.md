# Multi-region readiness

**Status: assessment and plan only — no multi-region deployment exists or has been attempted.** The brief's roadmap mentions "multi-region readiness" as a Phase 9 deliverable, and the only prior reference anywhere in the docs is one risk-register line (`docs/architecture/05-roadmap-and-risks.md`, R1: voice latency, mitigated by "regional nodes"). This document is the honest starting point: what multi-region would require given the current architecture, and what is deliberately deferred.

## Current architecture (single-region assumption)

- **Database**: one Supabase Postgres instance. Every tenant's data lives in the same physical database, isolated by RLS, not by region or shard.
- **Web app**: Next.js on a single deployment target (Vercel or equivalent — deployment target is not fixed in this codebase).
- **Worker**: one long-running Node process (`apps/worker`), polling the `jobs` table. Nothing about it assumes a specific region, but nothing distributes it either.
- **Voice pipeline**: the one place regional latency is explicitly a documented concern (`LATENCY_BUDGET_MS`, architecture doc §5) — Exotel/Deepgram/Sarvam calls all cross the network to wherever those providers' nearest endpoint is.

## What "multi-region" could mean here, and the honest tradeoffs

**1. Multi-region read replicas (lowest effort, partial benefit).**
Supabase supports read replicas in additional regions. This would speed up read-heavy pages (analytics, dashboards) for users physically far from the primary region, but every write (which is most of this app's mutation-heavy surface — leads, deals, conversations) still round-trips to the primary. `TenantScopedClient` and RLS both work unchanged against a replica for reads; no code change is required to read-scale this way, only infrastructure configuration. This is the only tier that requires zero application code changes.

**2. Multi-region active-active database (high effort, not recommended at this stage).**
Would require either a distributed Postgres (CockroachDB-style) or a custom conflict-resolution layer — a substantially different database, not a Supabase Postgres configuration change. Given Phase 0's own guardrail (pilot tenants, two industries, MVP scope), this is not proportionate to actual need yet, and no part of this codebase assumes eventual consistency, which active-active would introduce (e.g., `app.protect_last_owner()` and other invariant-enforcing triggers assume a single consistent view).

**3. Regional voice/telephony routing (the one piece the architecture doc already flags).**
Exotel already offers regional numbers; the real requirement here is picking a telephony/STT/TTS provider region close to each tenant's actual caller base — this is a provider-configuration decision (`provider_configs`, migration 0018, already supports per-category config), not a database architecture change. This is the most concretely actionable piece of "multi-region readiness" available today, and it's already schema-ready via the provider-config table built this phase.

## What would need to change before any of this is real

- **Data residency requirements are undefined.** No tenant-facing "which region is my data in" setting exists, and DPDP/GDPR-style residency requirements were never scoped into any migration. Before building actual multi-region infrastructure, this needs a product decision: does a tenant choose a region, or is it platform-wide?
- **The vault (migration 0018, Supabase Vault/pgsodium) is tied to one Postgres instance.** A multi-region secrets story would need to either replicate vault state carefully or move to a purpose-built regional-aware secrets manager — this is a real architecture change, not a config flag.
- **No load-balancing/failover runbook exists** (see `docs/hardening/runbook.md` for what does exist) — before multi-region readiness has any operational meaning, single-region failover needs to be a solved, tested problem first.

## Recommendation

Given the MVP-scale guardrails this whole project has operated under since Phase 0, the honest recommendation is: **do not build active multi-region infrastructure yet.** The proportionate next steps are (1) a read replica in a second region once real geographic usage data justifies it, and (2) picking region-appropriate telephony/STT/TTS provider endpoints per tenant using the `provider_configs` table this phase already built. Both are additive, low-risk, and don't require any of this codebase's consistency assumptions to change. Full active-active multi-region is a decision to revisit once tenant count and geographic spread justify the operational complexity it adds.
