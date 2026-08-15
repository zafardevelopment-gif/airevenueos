# Operational runbook

Practical, checkable procedures for the failure modes this system can actually produce today, based on what's really built (job queue, RLS, vault, webhooks) rather than generic on-call boilerplate.

## Dead-lettered jobs

**Symptom**: `apps/web/src/app/(admin)/admin/health` shows a rising "Dead jobs" count.

1. Open `/admin/health` and read the `last_error` column for the dead jobs — this is the actual exception message from the job handler, not a generic failure.
2. Each job `kind` maps to a file in `apps/worker/src/jobs/` — find the matching handler (e.g., `kind: 'campaign_tick'` → `campaign-tick.ts`).
3. A dead job has exhausted `max_attempts` (default 3, `supabase/migrations/0011_job_queue.sql`). To retry manually after fixing the root cause:
   ```sql
   update jobs set status = 'pending', attempts = 0, run_after = now()
   where id = <job_id>;
   ```
   Do this only after understanding why it failed — resetting a job that will deterministically fail again just burns another three attempts.
4. If an entire job `kind` is dead-lettering (not one job), check `apps/worker`'s process is actually running and has picked up the latest deploy — `queue.on(kind, handler)` registration in `apps/worker/src/index.ts` is the single place all handlers are wired; a missing registration silently drops that job kind.

## Webhook signature failures

**Symptom**: a provider (Meta, Resend, Razorpay, Stripe) reports repeated webhook delivery failures, or `console.error('[webhook:...] signature verification failed', ...)` appears in worker/app logs (see docs/hardening/security-audit.md — there is no structured log aggregation yet, so this means grepping raw stdout/stderr from the deployment).

1. Confirm the relevant secret env var is set and matches the provider dashboard exactly (`WHATSAPP_APP_SECRET`, `RESEND_WEBHOOK_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`) — a missing or stale secret is the far more common cause than an actual attack.
2. For WhatsApp specifically: check whether the channel's `secret_ref` (vault-stored, migration 0018) resolves — since migration 0018's hardening fix, a channel WITH a `secret_ref` that fails to resolve now fails closed rather than falling back silently. If a real tenant's WhatsApp channel stops working right after a vault outage, this is the first place to look.
3. If the failure is provider-side (they changed their signing scheme), the fix is in the corresponding adapter: `packages/providers/src/{whatsapp/meta-cloud,email/resend,payments/razorpay,payments/stripe}.ts`.

## Usage cap incorrectly throttling a tenant

**Symptom**: a tenant reports campaigns/sends silently stopping.

1. Check `/settings/usage` for that tenant (or query `usage_caps` directly) — a `throttle`-action cap that's been reached blocks further usage of that metric until the next billing month or until the cap is raised/removed.
2. The usage-cap-monitor job (`apps/worker/src/jobs/usage-cap-monitor.ts`) only recomputes every 4 hours by default — a cap that was raised will not immediately un-throttle; the actual point-of-spend enforcement (e.g., campaign-tick checking before it dials) is the real gate, and it reads the cap's current state fresh each time, so raising the limit takes effect on the next spend attempt, not on the next monitor tick.
3. To immediately clear a stuck `alert_sent_at` (so the next monitor tick re-evaluates cleanly):
   ```sql
   update usage_caps set alert_sent_at = null where tenant_id = '<tenant_id>' and metric = '<metric>';
   ```

## Vault secret unreadable

**Symptom**: `VaultClient.read` returns null for a `secret_ref` that should exist.

1. Confirm the `supabase_vault` extension is actually enabled in this environment (`select * from pg_extension where extname = 'supabase_vault';`) — it's enabled by migration 0018, but a database restored from a pre-0018 backup or a misconfigured project could be missing it.
2. Check the vault id itself is well-formed and exists: `select id from vault.secrets where id = '<secret_ref>';` — service-role access only (`app.vault_read_secret` is intentionally the only sanctioned decrypt path; do not query `vault.decrypted_secrets` directly outside of it even for debugging, to keep the audit trail of "who reads secrets" to one function).
3. If the vault entry is genuinely gone (deleted, corrupted), the channel/config needs its credential re-entered through the owning UI flow — there is no recovery path for a lost vault secret by design (that's the point of a vault).

## RLS isolation regression

**Symptom**: CI's `rls-isolation` job (`.github/workflows/ci.yml`) fails, or (far worse) a manual report that one tenant saw another's data.

1. This is the single most serious failure category this system has — treat it as an incident, not a bug ticket.
2. The build-time assertion appended to every migration (`raise exception` if any table lacks RLS) catches "forgot to enable RLS entirely" at migration-apply time, not at runtime — if a table somehow lost RLS after being created correctly, that assertion will not re-fire until the next migration runs.
3. Confirm every table's RLS is still both `ENABLE`d and `FORCE`d (`force` matters — without it, the table owner/service role bypasses RLS, and a bug elsewhere that runs a query as the wrong role could leak data):
   ```sql
   select relname, relrowsecurity, relforcerowsecurity
   from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';
   ```
4. Re-run the isolation test suite locally (`pnpm test:rls`, per `.github/workflows/ci.yml`) against the affected environment before considering it resolved.

## What this runbook does not cover

No structured logging/APM exists yet (see `docs/PHASE-9-SUMMARY.md`), so several of the above steps rely on grepping raw console output rather than querying a real log aggregator — this is itself the top item on the observability follow-up list, not an oversight in this runbook.
