# AI Revenue OS — Monorepo Structure

**Phase 0 deliverable.** pnpm workspaces + Turborepo.

---

## 1. Layout

```
ai-revenue-os/
├─ apps/
│  ├─ web/                     Next.js — tenant app + super admin + marketing
│  ├─ media/                   Voice call media plane (long-running Node)
│  └─ worker/                  Queue consumers
│
├─ packages/
│  ├─ db/                      Migrations, generated types, query helpers
│  ├─ core/                    Domain logic. NO framework, NO provider SDKs.
│  ├─ providers/               Provider abstraction layer + adapters
│  ├─ ui/                      Design system components
│  ├─ config/                  Zod-validated env, constants, tokens
│  └─ testing/                 Test factories, RLS isolation harness
│
├─ supabase/
│  ├─ migrations/              Numbered SQL (see schema doc §13)
│  ├─ functions/               Edge Functions (webhook receivers)
│  └─ seed.sql
│
├─ docs/
│  ├─ architecture/            01–05 (this set)
│  └─ design/                  Design system + screen specs
│
├─ infra/                      Dockerfiles, fly.toml, k8s manifests
└─ .github/workflows/
```

---

## 2. `packages/core` — the important one

This package holds all business logic and **imports nothing from Next.js, Supabase, OpenAI, or Exotel.** It depends only on interfaces defined in `packages/providers` and repository interfaces it declares itself.

That constraint is what makes the system testable without network access and swappable without rewrites. It is enforced by an ESLint `no-restricted-imports` rule, not by good intentions.

```
core/src/
├─ conversation/
│  ├─ engine.ts               channel-agnostic turn processing
│  ├─ context-builder.ts      RAG assembly + prompt composition
│  ├─ grounding.ts            confidence threshold + claim verification
│  ├─ memory.ts               lead memory read/merge
│  ├─ tools/                  book_meeting, send_whatsapp, escalate, …
│  └─ turn-state.ts           turn-taking / interruption state machine
│
├─ compliance/
│  ├─ outbound-guard.ts       THE chokepoint (api-contracts §4)
│  ├─ consent.ts
│  ├─ dnd.ts
│  ├─ session-window.ts       WhatsApp 24h rule
│  └─ channel-state.ts        sandbox → pending → live
│
├─ intelligence/
│  ├─ intent-scoring.ts
│  ├─ sentiment.ts
│  ├─ objections.ts
│  └─ learning-loop.ts        analysis → suggestion (never auto-applies)
│
├─ knowledge/
│  ├─ chunking.ts
│  ├─ extraction/             pdf, docx, pptx, xlsx, html
│  ├─ crawler.ts
│  └─ retrieval.ts            hybrid search + RRF
│
├─ campaigns/                 scheduler, dialer policy, retry
├─ billing/                   metering, caps, invoice calc, GST
├─ tenancy/                   TenantScopedClient, provisioning, impersonation
└─ shared/                    Result<T,E>, AppError, branded ids, clock
```

### Branded IDs
```typescript
type TenantId = string & { readonly __brand: 'TenantId' };
type LeadId   = string & { readonly __brand: 'LeadId' };
```
Passing a `LeadId` where a `TenantId` is expected becomes a compile error. In a multi-tenant system where a mixed-up id is a data leak, this is cheap insurance.

### The tenant-scoped client
```typescript
class TenantScopedClient {
  private constructor(private readonly tenantId: TenantId,
                      private readonly db: ServiceClient) {}

  static for(tenantId: TenantId): TenantScopedClient { … }

  from<T extends TenantScopedTable>(table: T) {
    return this.db.from(table).eq('tenant_id', this.tenantId);
  }
}
```
Backend planes may only obtain a DB handle this way. Raw service-role clients are lint-banned outside `packages/db/src/internal/`. This is the mitigation for risk R2 — the single most dangerous failure mode in the system.

---

## 3. `packages/providers`

```
providers/src/
├─ llm/        types.ts, openai.ts, anthropic.ts, registry.ts
├─ stt/        types.ts, deepgram.ts
├─ tts/        types.ts, sarvam.ts, elevenlabs.ts
├─ telephony/  types.ts, exotel.ts, twilio.ts
├─ whatsapp/   types.ts, meta-cloud.ts
├─ email/      types.ts, ses.ts, resend.ts
├─ payments/   types.ts, razorpay.ts, stripe.ts
└─ resolver.ts   tenant override → plan default → platform default
```

Each category exports **only** its interface and a registry. Adapter modules are never imported directly by `core` or apps.

---

## 4. `apps/web` route groups

```
app/
├─ (marketing)/          /, /pricing
├─ (auth)/               /login /signup /forgot-password /reset-password /verify-email
├─ (onboarding)/         /onboarding/[step]
├─ (app)/                tenant app — nav rail + ops ticker shell
│  ├─ dashboard/  employees/  knowledge/  products/  campaigns/
│  ├─ leads/  deals/  tasks/  live/  inbox/  analytics/
│  ├─ meetings/  billing/  compliance/  settings/
├─ (admin)/              super admin — distinct top accent line
│  ├─ tenants/  plans/  providers/  templates/  analytics/
│  ├─ health/  announcements/  resellers/  compliance/
└─ api/
   ├─ v1/                public REST
   └─ webhooks/          provider receivers
```

---

## 5. Testing strategy

| Layer | Tool | What it proves |
|---|---|---|
| Unit | Vitest | `core` logic, pure, no network |
| Contract | Vitest + MSW | Each provider adapter satisfies its interface identically |
| **RLS isolation** | Vitest + real Postgres | **No cross-tenant access. Blocks merge.** |
| Integration | Vitest + Testcontainers | Migrations, RPCs, queue jobs |
| E2E | Playwright | Onboarding → sandbox conversation → go-live |

The RLS suite is generated from the table list, so a new table without isolation coverage fails CI:

```typescript
describe.each(TENANT_SCOPED_TABLES)('isolation: %s', (table) => {
  it('tenant A cannot read tenant B rows',   async () => { … });
  it('tenant A cannot insert into tenant B', async () => { … });
  it('tenant A cannot update tenant B rows', async () => { … });
  it('tenant A cannot delete tenant B rows', async () => { … });
});
```

---

## 6. CI pipeline

```
typecheck → lint (incl. import-boundary + no-raw-service-client)
          → unit → migration dry-run → RLS isolation → integration
          → build → E2E (preview) → deploy
```

RLS isolation runs on every PR. It is not optional and not skippable.
