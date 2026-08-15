# Security audit — Phase 9

Code-level review of the surfaces most likely to be attacked: RLS coverage, the four inbound webhook routes, the vault RPCs, server actions, API-key hashing, and impersonation. This is a **code review**, not a penetration test — no live traffic was sent against a running instance, no fuzzing, no dependency/CVE scan. See "What this is not" at the bottom.

## Findings fixed during this phase

**1. WhatsApp webhook could silently verify against the wrong tenant's secret.**
`apps/web/src/app/api/webhooks/whatsapp/route.ts` — `resolveWhatsAppSecret` fell back to a shared platform-wide env-var credential whenever a channel's vault-stored secret existed but failed to resolve (vault outage, malformed JSON). Once more than one tenant has a real WhatsApp channel connected, a transient vault-read failure for tenant A would authenticate inbound requests against a different (shared) secret rather than rejecting them — a cross-tenant forgery vector, low-severity today only because no channel has ever had a populated `secret_ref` (Phase 4/7 gap). **Fixed**: a channel with a non-null `secret_ref` now fails closed (returns null, request rejected) if the vault read fails or the payload is malformed; the env-var fallback only applies when no `secret_ref` exists at all (the single-tenant/local-dev case).

**2. Migration 0018's `secret_ref` column type change (`text` → `uuid`) discarded existing values with no guard.**
`supabase/migrations/0018_vault_hardening.sql` originally cast both `channels.secret_ref` and `calendar_connections.secret_ref` to `uuid` via `using null`, silently destroying any pre-existing value. True today only because no row has ever been populated — but nothing enforced that assumption. **Fixed**: added a `do $$ ... raise exception ... $$` guard before the cast that fails the migration loudly if either table has any non-null `secret_ref`.

**3. WhatsApp's one-time subscription-verification token check used `===` instead of a timing-safe comparison.**
`apps/web/src/app/api/webhooks/whatsapp/route.ts` GET handler. Low severity (a low-entropy, admin-configured string checked over HTTPS, not a per-message HMAC), but inconsistent with every other signature check in the codebase, all of which use `timingSafeEqual`. **Fixed**: added a `tokensMatch` helper using `crypto.timingSafeEqual` with a length check.

## Findings documented as accepted risk (not fixed this phase)

**4. Stripe webhook has no timestamp/replay-window check.** Stripe's documented HMAC scheme includes a timestamp (`t=`) specifically so a captured valid webhook can be rejected after a tolerance window; this codebase verifies the signature but does not check `t=` age. Exploitability requires an attacker who has already captured a valid signed payload (itself requires a prior compromise), so this is a defense-in-depth gap, not an open door. Fix by adding a `Math.abs(now - timestamp) > 300` check in `packages/providers/src/payments/stripe.ts`'s `verifyWebhookSignature`.

**5. The knowledge-base URL crawler's SSRF guard (`assertPublicHost` in `apps/web/src/app/(app)/knowledge/actions.ts`) checks the hostname once at request time, not at fetch time in the worker** — a DNS-rebinding attack (hostname resolves to a public IP at validation, then to an internal IP by the time the worker actually fetches it) could bypass it. The worker plane was out of scope for this audit pass; flagging for whoever next touches `apps/worker/src/jobs/crawl-website.ts`.

**6. Impersonation's database-level write-blocking is built and RLS-tested, but currently unreachable end-to-end.** `app.has_role()` correctly returns false during impersonation unless a `impersonation_write` JWT claim is set, and this one function gates nearly every write policy in the schema. But per `apps/web/src/app/(admin)/admin/tenants/[id]/actions.ts`, the `act_as_tenant` JWT claim that would make `app.current_tenant_id()`/`app.is_impersonating()` resolve to anything during a real request is not wired up yet — impersonation today only drives a UI banner. This means the write-blocking mechanism is inert (safe by omission), not exercised. **Action for whoever wires up real claim injection**: re-verify this write-blocking against a live `act_as_tenant` JWT before considering impersonation complete, since it has never been tested against a real token.

## What was reviewed and found correct

- **RLS**: every one of the 18 migrations enables and forces RLS on every table (enforced mechanically by the `do $$ ... raise exception ...` coverage assertion appended to every migration since 0006). Every write policy pairs a `using` and `with check` clause scoped to `tenant_id = app.current_tenant_id()`.
- **Vault RPCs** (`app.vault_store_secret`/`vault_read_secret`/`vault_delete_secret`, migration 0018): all `security definer`, all explicitly `revoke execute ... from authenticated, anon`. No RLS policy or other function references `vault.decrypted_secrets` directly — `VaultClient` (`packages/db/src/vault-client.ts`) via `serviceClient()` is the only path.
- **Server actions**: spot-checked across billing, A/B tests, API keys, usage caps, general settings, and knowledge base — every action calls a `require*` auth guard before touching the database, and zod validation runs before any write in all of them.
- **API key hashing** (`apps/web/src/lib/api-keys.ts`): scrypt with a random 16-byte salt per key, correct `timingSafeEqual` usage with a length check first (avoiding the throw on mismatched lengths), and every malformed-input path (missing salt/hash segment, non-hex characters) fails closed to `false` rather than throwing.
- **Webhook signature verification**: all four inbound webhook routes (WhatsApp, email/Resend, Razorpay, Stripe) verify a signature before trusting the payload body, and every underlying provider adapter uses `Buffer` length checks + `timingSafeEqual`, never a bare `===`, for the actual HMAC comparison. Missing-webhook-secret env vars fail closed (500) in all four routes.

## What this is not

- **Not a penetration test.** No live traffic was sent against a running deployment; there is no deployment to send it against yet.
- **Not a dependency/CVE audit.** `pnpm audit` or a SAST tool (CodeQL, Semgrep) was not run as part of this pass — the existing CI (`.github/workflows/ci.yml`) does not include one either; adding a `pnpm audit --audit-level=high` step or CodeQL workflow is a concrete, low-effort next step.
- **Not exhaustive.** This pass covered the highest-value attack surfaces (webhooks, vault, RLS, server actions) given the time available; it did not review every one of the ~90 server action files or every RLS policy line-by-line.
