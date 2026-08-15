# Load test plan

**Status: written, not yet executed.** No target environment (staging or production deployment) exists to run this against. The script at `scripts/load-test/api-smoke.js` is real and ready to run the moment one does — this document is the plan and target numbers, not a report of results.

## Why these targets

The only numeric performance target that exists anywhere in the brief or architecture docs is the voice pipeline latency budget (`packages/config/src/constants.ts` — `LATENCY_BUDGET_MS`, total 1200ms p95, architecture doc §5). No general API throughput or page-load target was ever specified for Phases 0–8, so the numbers below are a reasonable default for a pilot-scale B2B SaaS product (per Phase 0's own MVP guardrails — two industries, pilot tenants), not a number derived from measured production traffic. Revisit once real usage data exists.

| Surface | Target | Rationale |
|---|---|---|
| Server-rendered page (`/dashboard`, `/analytics`, etc.) | p95 < 800ms, p99 < 2000ms | Each of these pages runs 2-4 parallel Supabase queries against RLS-scoped tables (see e.g. `apps/web/src/app/(app)/analytics/page.tsx`) — 800ms is generous headroom over that shape without masking a real regression. |
| Public REST API (once built — brief §12) | 100 req/min per key, `429` + `Retry-After` on excess | Already documented in `docs/architecture/03-api-contracts.md:61` as the intended contract; not yet implemented (see `docs/PHASE-9-SUMMARY.md`). |
| Worker job throughput | Sustained ~50 jobs/sec before revisiting the Postgres-native queue | Explicitly called out as the queue's own design ceiling in `supabase/migrations/0011_job_queue.sql`'s header comment. |
| Error rate under load | < 1% | Standard SLO floor; not brief-specific. |

## How to run it

```bash
# 1. Install k6 (https://k6.io/docs/get-started/installation/)
# 2. Deploy the app to a real staging environment — this cannot be run
#    against localhost in any meaningful way, since the whole point is
#    measuring real network + database latency under concurrent load.
# 3. Create a test tenant and an API key for it (once the API key screen —
#    apps/web/src/app/(app)/settings/api-keys — has a real key to use).
k6 run -e BASE_URL=https://staging.example.com -e API_KEY=arvo_live_xxx scripts/load-test/api-smoke.js
```

The script runs two k6 scenarios: a steady 20-VU baseline for 5 minutes, then a ramping spike to 100 VUs over the next 4 minutes layered on top — chosen to distinguish "slow under normal load" (a real regression) from "slow only under a traffic spike" (a capacity-planning question, not necessarily a bug).

## What this does NOT cover

- **The worker queue and voice pipeline** are not exercised by this script — it only hits web app routes. A worker-specific load test (enqueueing N jobs/sec and measuring queue drain time) is a natural follow-up once a staging environment exists, using the same `jobs` table counts the admin health screen (`apps/web/src/app/(admin)/admin/health`) already surfaces.
- **Multi-tenant fairness** (does one tenant's load starve another's queries) is not measured here — RLS makes cross-tenant query correctness safe, but noisy-neighbor performance isolation is a separate, unmeasured question.
- **Real payment webhook load** — Razorpay/Stripe checkout doesn't exist yet (`docs/PHASE-8-SUMMARY.md`), so there is no real traffic pattern to model for those routes beyond "signature verification is O(1) and fast," which is true by inspection, not by measurement.

## Next steps once a staging environment exists

1. Run the steady-state scenario alone first; confirm p95/p99 against the targets above with realistic seed data (hundreds of leads/conversations per tenant, not empty tables — empty-table query times are not representative).
2. Run the full script (steady + spike) and watch Supabase's own connection-pool metrics during the spike — the RLS-scoped `TenantScopedClient` pattern means every request holds a real Postgres connection, so pool exhaustion under spike is the most likely first failure mode, not application code.
3. If a bottleneck surfaces, profile with `EXPLAIN ANALYZE` on the specific query, not by guessing — the schema's rollup tables (`analytics_daily`, `usage_daily`) exist specifically so dashboard reads don't scale with tenant history, so a regression here likely means a *new* screen queries a raw event table directly instead of a rollup, which is the first thing to check.
