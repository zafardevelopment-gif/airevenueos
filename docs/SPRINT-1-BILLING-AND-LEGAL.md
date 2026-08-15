# Sprint 1 — Live billing + legal pages

Closes items **A1, A2, A3** from `ROADMAP-GAPS-AND-SEQUENCE.md`. **A4** (voice latency spike) is untouched — it needs real Exotel audio, not code.

---

## What changed

### A3 · Legal pages

| File | Purpose |
|---|---|
| `packages/config/src/constants.ts` → `LEGAL_ENTITY` | Single source for entity name, address, grievance officer, CIN/GSTIN, jurisdiction |
| `apps/web/src/app/(marketing)/legal-shell.tsx` | Shared prose chrome (`LegalShell`, `Section`, `List`) |
| `(marketing)/terms/page.tsx` | Terms of Service |
| `(marketing)/privacy/page.tsx` | Privacy Policy — DPDP 2023 + GDPR |
| `(marketing)/refunds/page.tsx` | Refund & Cancellation Policy |
| `(marketing)/contact/page.tsx` | Entity + grievance officer details |
| `(marketing)/layout.tsx` | Footer links to all four |
| `(auth)/signup/signup-form.tsx` | Terms/privacy text is now real links |

Four documents rather than two because **Razorpay merchant onboarding checks for a refund/cancellation policy and a contact page naming the entity**, not just terms and privacy. Meta WhatsApp Business verification and both app stores check the same set.

Two substantive positions are written into the prose, and they should be read before they are published:

- **Terms §4** places communications compliance — consent, DLT registration, DND exemptions, recording disclosure — on the customer, with us providing tooling rather than assuming liability. This is the only defensible position for a platform that sends on a customer's behalf, but it must match what sales says.
- **Privacy §1** distinguishes account data (we are the fiduciary) from customer data (we are a processor). Every other clause depends on that split.

### A1 · Live Razorpay Subscriptions

| File | Change |
|---|---|
| `supabase/migrations/0023_payment_provider_plan_refs.sql` | `plans.provider_plan_ids` jsonb + shape constraint; `subscriptions.pending_plan_id` / `pending_plan_effective_at` + paired constraint + partial index |
| `packages/providers/src/payments/types.ts` | `providerPlanId`, `billingCycle`, `billingStartsAt`, `ChangePlanRequest`, `CancelSubscriptionOptions`; event union widened to `charged` / `updated` / `past_due` |
| `packages/providers/src/payments/razorpay.ts` | **Real implementation** — Subscriptions API, HTTP Basic auth, single request funnel with error classification, 20 s timeout, plan-id prefix guard, trial-aware `start_at`, notes carrying tenant + plan for traceability |
| `packages/providers/src/payments/razorpay.test.ts` | 28 tests — all passing |
| `packages/providers/src/payments/stripe.ts` | Interface satisfied; still `not_configured` (honest) |
| `packages/db/src/billing-client.ts` | New service-role surface for billing writes |
| `apps/web/src/app/api/webhooks/razorpay/route.ts` | Handles the full event set, promotes pending plans, retries on transient failure |
| `packages/config/src/env.ts`, `apps/web/.env.example` | `RAZORPAY_KEY_ID` / `_KEY_SECRET` / `_WEBHOOK_SECRET`, all optional |

### A2 · Plan change / upgrade

| File | Change |
|---|---|
| `apps/web/src/app/(app)/billing/actions.ts` | `startCheckout`, `changePlan`, `cancelScheduledPlanChange`, `cancelSubscription`, `resumeSubscription` |
| `apps/web/src/app/(app)/billing/subscription-controls.tsx` | Client UI with upgrade/downgrade timing shown *before* confirming |
| `apps/web/src/app/(app)/billing/page.tsx` | Reads the full plan catalogue, renders controls for `billing.manage` holders only |
| `apps/web/src/app/(app)/billing/payment-methods/page.tsx` | Reports real mandate state; no card form, deliberately |
| `(admin)/admin/plans/{actions.ts,plan-form.tsx}` | Razorpay plan id field, validated on the `plan_` prefix |
| `packages/db/src/audit.ts` | Four billing audit actions |

---

## Design decisions worth defending

**Subscriptions API, not Orders.** Orders means a fresh payment link and a manual renewal decision every cycle — the largest source of involuntary churn in Indian SaaS. Subscriptions register a UPI/card e-mandate once and debit automatically.

**Only the webhook grants entitlement.** `startCheckout` creates the subscription at Razorpay and records its id, but never sets `status = 'active'`. A customer who opens the hosted authorisation page and closes it has paid nothing. Activation happens in `/api/webhooks/razorpay` on `subscription.activated` / `subscription.charged`.

**Upgrades immediate, downgrades at cycle end.** The customer already paid for the current period; removing a feature mid-period would be charging for something and then withdrawing it. This is what `pending_plan_id` is for. The UI states which will happen, and when, before the customer confirms.

**Plan changes reuse the existing mandate.** Cancel-and-resubscribe would destroy the e-mandate and force re-authorisation, turning a one-click upgrade into a step the customer can abandon. Razorpay's `schedule_change_at` avoids that.

**A fifth service-role surface, not a widened RLS policy.** `subscriptions` is read-only to authenticated clients by design (0017) — a client-writable subscription row is a client-writable entitlement. `BillingClient` takes an explicit `tenantId` on every method and is documented as trusting its caller to have checked `billing.manage`.

**No card fields in our DOM.** Razorpay's hosted page collects the mandate. A card input here would pull the application into PCI-DSS scope for no benefit.

**`provider_plan_ids` is a map, not two typed columns.** Adding a payment provider should not require a migration, matching how `packages/providers/src/resolver.ts` already treats every other vendor.

---

## Verification performed

- `packages/providers` Razorpay adapter + types + tests: **`tsc --noEmit` clean** under the repo's `strict` + `exactOptionalPropertyTypes` + `noUncheckedIndexedAccess`, and **28/28 vitest tests pass**.
- Every other changed file: syntax and local type checks clean. A full `pnpm typecheck` was **not** run — the workspace `node_modules` is a pnpm store built on Windows and does not resolve in the Linux toolchain used for this pass.

> **Run `pnpm typecheck && pnpm lint && pnpm test` locally before merging.** Two places are most likely to need a nudge: the typed join in `BillingClient.getSubscriptionForCheckout` (defended with a cast, but `supabase-js` may infer it differently against the hand-authored types), and the hand-edited `packages/db/src/generated/database.types.ts` — regenerate it with `pnpm db:types` once migration 0023 is applied.

---

## Manual steps before this can take a rupee

1. **Fill `LEGAL_ENTITY`** in `packages/config/src/constants.ts`. Every field marked `TODO` will fail a gateway or store review. The entity name must match the certificate of incorporation exactly.
2. **Have a lawyer read the four legal pages.** The prose is a good-faith operating draft written against what the product actually does. It is not legal advice, and §4 of the terms allocates real liability.
3. **Apply migration 0023**, then `pnpm db:types`.
4. **Create each plan in Razorpay** (dashboard → Subscriptions → Plans) with a price and cycle matching the `plans` row — we do not sync them — then paste each `plan_xxx` into the plan's Razorpay plan ID field in `/admin/plans`. A plan without one still works for trials; it simply cannot be charged for, and the billing UI says so.
5. **Set the three `RAZORPAY_*` env vars.** Start with `rzp_test_*`.
6. **Register the webhook** at `<NEXT_PUBLIC_APP_URL>/api/webhooks/razorpay` and subscribe: `subscription.activated`, `subscription.charged`, `subscription.updated`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `invoice.paid`, `invoice.payment_failed`. Copy the webhook secret into `RAZORPAY_WEBHOOK_SECRET` — it is **not** the API key secret.
7. **Test end to end in Razorpay test mode:** trial → set up payment → authorise → confirm the row flips to `active` → upgrade (immediate) → downgrade (scheduled) → cancel.

---

## Known gaps left open

- **Coupons do not reduce what Razorpay charges.** `providerOfferId` is plumbed through the adapter, but nothing mirrors our `coupons` rows into Razorpay offers. Applying a coupon today discounts our invoice record while the gateway debits the full amount. Either mirror them or block coupon use at checkout — do not ship as-is.
- **Downgrade promotion depends on the webhook.** If `subscription.updated` never arrives, `pending_plan_id` stays set past its effective date. The partial index `subscriptions_pending_plan_idx` exists so a reconciliation job can sweep for it; that job is not written.
- **`resumeSubscription` cannot un-cancel a live mandate.** Razorpay has no such operation; the action says so and points the customer back to checkout rather than clearing the flag locally and lying about it.
- **No proration arithmetic of our own.** Razorpay computes the upgrade difference. Our `invoices` table records what the gateway reports, so the two can disagree briefly until the invoice webhook lands.
- **Stripe is still `not_configured`.** International billing is now a credentials-and-implementation task rather than a refactor.
