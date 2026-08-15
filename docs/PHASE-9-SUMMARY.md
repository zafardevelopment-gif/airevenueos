# Phase 9 — Hardening

## What was built

**Secrets vault (real, migration 0018)**
- Enabled `supabase_vault` (pgsodium-backed, no external account needed) and added `app.vault_store_secret`/`vault_read_secret`/`vault_delete_secret` RPCs — `security definer`, revoked from `authenticated`/`anon`, callable only via service role.
- `VaultClient` (`packages/db/src/vault-client.ts`) is the one sanctioned surface for reading/writing secrets, mirroring the existing `WebhookClient` pattern.
- Migrated `channels.secret_ref` and `calendar_connections.secret_ref` from bare `text` to real `uuid` vault references (both were empty — no OAuth/connect flow has ever populated them — so this is a type change, not a data migration; a guard now raises if that assumption is ever false).
- Wired the WhatsApp inbound webhook's credential resolution to actually call the vault instead of reading env vars unconditionally.

**Schema for screens 57-58, 64-68 (also migration 0018)**
- `api_keys` (scrypt-hashed, never-stored-raw), `webhook_endpoints` (outbound registration only, no delivery job), `notification_preferences` (per-user per-kind opt-in), `announcements` (platform broadcast), `provider_configs` (platform + per-tenant provider overrides, formalizing the `ProviderConfigLoader` contract `packages/providers` already expected), `prompt_templates` (per-industry admin-curated library).

**Screens**
- Tenant-facing: API keys & webhooks (58), notification preferences (57).
- Platform admin: AI model & provider configuration (64), prompt template library (65), platform-wide analytics (66), system health & logs (67, job-queue-based), announcements broadcast (68).

**Security work**
- Full findings in `docs/hardening/security-audit.md`. Three real issues found and fixed: (1) the WhatsApp webhook's credential resolver could silently fall back to a shared platform secret on a vault-read failure, verifying a request against the wrong tenant's credential — now fails closed; (2) migration 0018's `secret_ref` type-change had no guard against discarding real data — added one; (3) the WhatsApp subscription-verification token check used `===` instead of a timing-safe comparison — fixed. Three more documented as accepted risk for now (Stripe webhook replay window, DNS-rebinding TOCTOU on the crawl SSRF guard, impersonation write-blocking being correct-but-currently-unreachable pending claim-injection work).
- CI: added `pnpm --filter @arvo/core test` to the main verify job (the vitest suite was never actually run in CI before this — only the RLS isolation suite was), and a non-blocking `pnpm audit` job.

**Load testing**
- `scripts/load-test/api-smoke.js` — a real, runnable k6 script (steady + spike scenarios) with target thresholds. `docs/hardening/load-test-plan.md` documents the targets and how to run it.

**Runbook**
- `docs/hardening/runbook.md` — concrete procedures for the failure modes this system can actually produce: dead-lettered jobs, webhook signature failures, usage-cap throttling confusion, vault secret resolution failures, RLS isolation regressions.

## Key decisions

- **Vault: real integration, not a stub.** Unlike payments/calendar OAuth, Supabase Vault needs no external account or live credentials — it's part of the Postgres extension already in use — so this was buildable for real rather than gap-flagged, per explicit confirmation before starting this phase.
- **Load testing and multi-region are plans, not measurements.** No deployed staging/production environment exists for this project, so there is nothing to run a load test against or migrate to multi-region. What's delivered is a genuinely runnable script with justified target numbers (`docs/hardening/load-test-plan.md`) and an honest architecture assessment recommending against building multi-region infrastructure yet (`docs/hardening/multi-region-readiness.md`), given Phase 0's own MVP-scale guardrails.
- **The security audit is a code review, not a pen-test.** No live traffic was sent against a running deployment (none exists); this is systematic reading of the highest-value attack surfaces (RLS, webhooks, vault, server actions, API-key hashing, impersonation) with three real bugs found and fixed during the pass, not just documented.
- **`prompt_templates` has no consumer yet.** `generateOnboardingAssets` still calls the LLM fresh per tenant by design (so onboarding content isn't identical across every same-industry tenant) — this table is a library a future revision could seed from, not a currently-wired fallback.

## Honest gaps

- **No real observability/APM.** Every worker job and webhook route logs via plain `console.*` — no structured logger, no Sentry/equivalent, no correlation IDs, no metrics or tracing. The system-health screen (67) shows job-queue counts because that's the only real signal available without adding external infrastructure.
- **Outbound webhook delivery is unbuilt.** `webhook_endpoints` registers a tenant's receiving URL and shows health counters, but nothing in `apps/worker` actually sends an event to it yet — no delivery job, no retry/backoff, no signing-on-send logic (the `secret_ref` exists for this purpose but is unused).
- **No live pen-test, load test run, or multi-region deployment** — all three require infrastructure and/or credentials this environment doesn't have. What exists instead: a real security code-review with fixes, a runnable load-test script with justified targets, and an honest multi-region readiness assessment recommending against premature investment.
- **`pnpm audit` is non-blocking in CI** — added as visibility, not yet wired to fail builds, since a young monorepo's transitive-dependency advisories need a triage process before that gate can be trusted not to block on unfixable noise.
- **Impersonation's DB-level write-blocking has never been tested against a real `act_as_tenant` JWT** — the mechanism (`app.has_role()` returning false during impersonation) is correct by RLS-policy inspection, but the claim injection that would make it reachable in a live request isn't wired up yet (a pre-existing gap from earlier phases, re-surfaced by this audit).

## What the next phase needs

- Phase 10 (Multi-industry) does not depend on anything unresolved here — proceed as planned.
- Whoever adds real observability should start with the worker's job handlers (highest-value place to add structured logging first, since dead-lettered jobs are already the system's most visible failure signal) and wire the system-health screen to a real log query once one exists.
- Whoever wires up the `act_as_tenant` claim injection for impersonation must re-verify the write-blocking behavior against a live token before considering impersonation complete — see `docs/hardening/security-audit.md` finding 6.
- Outbound webhook delivery (a worker job that reads `webhook_endpoints`, POSTs with an HMAC signature using the vault-stored secret, tracks `failure_count`/backoff) is a natural, self-contained follow-up — the schema and UI are ready for it.
