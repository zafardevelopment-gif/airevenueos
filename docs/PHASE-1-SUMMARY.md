# Phase 1 — Foundation · Complete

**Verification:** `typecheck` 6/6 packages · `lint` clean · `next build` 17 routes.

---

## What was built

### Monorepo
pnpm workspaces + Turborepo. Five packages, one app.

```
apps/web                Next.js 15 App Router
packages/config         Zod-validated env, design tokens, domain constants
packages/core           Result/AppError, branded IDs — framework- and vendor-free
packages/db             Supabase clients, TenantScopedClient, audit logger
packages/ui             Design system
packages/testing        RLS isolation suite
supabase/migrations     0001–0006
```

Per your confirmation, only `apps/web` exists — the media and worker planes get scaffolded in Phases 2/4 when they're actually needed.

### Database (migrations 0001–0006)

Six tables: `tenants`, `user_profiles`, `tenant_invitations`, `feature_flags`, `audit_logs`, `impersonation_sessions`.

Four Postgres functions drive authorization: `app.current_tenant_id()`, `app.is_platform_admin()`, `app.has_role()`, and the `custom_access_token_hook` that injects claims into every JWT. Without that hook, `current_tenant_id()` returns null and every policy denies — it is the keystone of the whole model.

**Defences that go beyond RLS**, because RLS grants row access but cannot restrict *columns*:

| Guard | Prevents |
|---|---|
| `protect_role_escalation` | A user setting their own role to `owner`, or granting themselves platform admin |
| `protect_tenant_status` | A tenant un-suspending itself |
| `protect_last_owner` | An owner locking their whole team out of billing |
| `freeze_tenant_id` | A row being moved between tenants |
| `check_tenant_hierarchy` | Reseller cycles and grandchildren |
| `audit_reason_required` CHECK | Impersonation/export/suspension without a stated reason |

`audit_logs` has **no client-facing INSERT/UPDATE/DELETE policy at all**. Under RLS that means denied — the trail cannot be forged or erased through the API by anyone, including a tenant owner or a platform admin using the normal app.

Migration `0006_rls_assertion` fails the build if any table in `public` lacks RLS. That converts "we enforce RLS everywhere" from a convention into a build-time guarantee.

### Screens (11 of 11 planned)

Auth 3–7 · Dashboard 17 · Settings 54–56 · Super Admin 60–61 · plus onboarding shell, workspace recovery, suspended-account, 404.

### The isolation suite

15 tests across four groups: cross-tenant read/write/update/delete, privilege escalation, audit integrity, and a meta-test that fails if a tenant-scoped table is added without coverage. Wired into CI as a **required** job running against real Postgres with real migrations.

---

## Problems hit and how they were resolved

**`@supabase/ssr` 0.5.2 broke the type system.** Roughly 60 `never` errors. The version I specified predates the `__InternalSupabase` marker that supabase-js 2.110 requires, so the `Database` generic silently degraded to `never` everywhere. Upgraded to 0.12.3; 60 errors → 1.

**`TenantScopedClient` fought postgrest-js generics.** postgrest resolves column names from a *literal* table name, so a generic `T extends TenantScopedTable` leaves `.eq('tenant_id', …)` unresolvable. My first fix cast to `any` and produced 40+ unsafe-access lint errors — which was the lint working correctly. Rewrote so widening happens in one private method behind a narrow declared interface; every public method returns a precise row type.

**`typedRoutes` caught real gaps.** Links to `/onboarding/1` and `/signup/workspace` failed the build because those routes didn't exist. The second was a genuine bug: a user whose provisioning failed would have been stuck in a redirect loop with no way out. Both now exist.

**My own lint rules fired twice, both correctly.** Middleware reads `process.env` directly (documented exemption — it runs in the edge runtime before the config module loads). And `formData.get()` returns `string | File`, so `String(...)` on it could produce `[object Object]`.

---

## Shortcuts taken — read this list

1. **Impersonation records the session but does not yet mint the `act_as_tenant` JWT claim.** The audit row, the reason requirement, the 15-minute expiry, the read-only default and the banner all work. Injecting the claim needs a custom token exchange the client SDK can't do alone. Until that lands in Phase 2, an admin sees tenant data through the read-only admin views rather than the tenant app itself. **The security model is complete; the convenience is not.**

2. **`database.types.ts` is hand-authored.** It must be regenerated with `pnpm db:types` once the local stack runs. Drift between this file and the migrations is a lie the compiler will believe.

3. **The isolation suite has never actually run.** It typechecks and is wired into CI, but needs Docker + `supabase start`. Until it runs green, tenant isolation is *designed* but not *demonstrated*.

4. **Two settings actions fail silently on invalid input.** `updateCompanyProfile` and `updateOwnProfile` return `void` because a plain `<form action>` can't surface a return value. Phase 2 moves both to `useActionState`.

5. **Team invitations are UI-only.** The `tenant_invitations` table and RLS exist; the send/accept flow does not.

6. **Dashboard metrics are hardcoded zeroes** with hints explaining why. Deliberate — real zeroes with an explanation beat sample data that teaches people to distrust the numbers later.

---

## To run this locally

```bash
pnpm install
supabase start          # needs Docker
pnpm db:reset           # applies 0001–0006
pnpm db:types           # regenerate — see shortcut 2
pnpm dev
```

Then set `apps/web/.env.local` from the keys `supabase start` prints.

**Do this first:** run `pnpm test:rls` and confirm it passes. That is the one result that tells you the foundation is sound.

---

## Still open from Phase 0

The eight decisions in `docs/architecture/05-roadmap-and-risks.md` §4 have not been signed off. Phase 1 proceeded on the two that constrain it — three-plane architecture and the 28-screen MVP cut — because they only affect what gets built *next*. The rest still need a decision before Phase 2 commits to them.

**Phase 2 is Onboarding + Knowledge Base:** the 9-step wizard, website crawler, document ingestion (PDF/DOCX/PPTX/XLSX), embeddings + hybrid retrieval, AI generation of FAQs and scripts, and sandbox mode. Estimated 5–6 weeks.
