# Phase 8 — Billing & Usage

## What was built

**Schema (migration 0017)**
- `plans` — platform-wide catalog (base price, per-employee, per-call-minute pricing, included caps).
- `subscriptions` — one per tenant, own lifecycle (`trialing`/`active`/`past_due`/`cancelled`) independent of `tenants.status`.
- `coupons` + `coupon_redemptions` — percent/fixed discounts, redemption tracked to prevent reuse past `max_redemptions`.
- `invoices` — GST-compliant (separate `gst_rate`/`gst_amount` columns), server-assigned sequential invoice numbers, `platform_cost` for reseller margin auditability.
- `usage_caps` — tenant-configurable monthly limits per `usage_metric`, `notify` or `throttle` action, alert-threshold percentage.
- `reseller_configs` — per-sub-tenant billing markup (percent/fixed) and white-label branding, built on top of the existing `tenants.parent_tenant_id` one-level hierarchy.

**Core logic (`packages/core/src/billing/`, 20 tests)**
- `evaluateUsageCap` — pure decision function (alert vs. throttle), same "state in, decision out" shape as the outbound compliance guard; its `shouldThrottle` output is exactly what that guard's `usage.capExceeded` input expects.
- `calculateInvoice`/`calculateSubtotal`/`applyCoupon`/`applyResellerMarkup` — GST and discount arithmetic, rounding once per calculation, coupon discount capped at the subtotal (never negative), reseller markup floored at zero.

**Provider layer (`packages/providers/src/payments/`)**
- `PaymentsProvider` interface, `RazorpayPaymentsProvider`, `StripePaymentsProvider` — webhook signature verification is real (HMAC schemes need only the shared secret, not live API access); `createCheckoutSession`/`cancelSubscription` throw `PaymentsProviderError` with `kind: 'not_configured'`.

**Worker jobs**
- `usage-cap-monitor.ts` + scheduler (every 4h) — sums the month's `usage_daily` per metric, alerts once per billing month, computed via `evaluateUsageCap`.
- `invoice-generation.ts` + scheduler (every 6h) — generates a draft invoice from actual plan + usage (employee count, call minutes) when a subscription's period ends, then advances the period.

**Webhooks & routes**
- `/api/webhooks/razorpay`, `/api/webhooks/stripe` — real signature verification, real subscription/invoice status resolution via new `WebhookClient` methods; dormant until checkout produces real provider ids.
- Screens: Billing/plan/invoices (50), Usage meters & caps (51), Payment methods (52, gap-flagged), Plans & pricing admin config (63), Reseller management (69) + detail with markup config (71–72 combined), White-label branding (59, read-only to the tenant).

## Key decisions

- **Subscription state is separate from `tenants.status`.** A `past_due` subscription and a `suspended` tenant are related but distinct state machines — billing failure doesn't have to mean instant product lockout, and the two can evolve independently (e.g. a grace period).
- **`usage_caps` is the only billing table clients can write.** Everything else (`subscriptions`, `invoices`) is read-only to clients — plan changes and payment status flow only through the service-role checkout/webhook path, so a client can never mark its own subscription `active` or an invoice `paid`.
- **Reseller markup and white-label branding are platform-admin-configured, not reseller self-service.** The `/settings/branding` screen a reseller sees is read-only — since markup has billing implications, letting a reseller edit its own margin config unsupervised felt like the wrong default for a first pass.
- **Reseller screens 71/72 combined into one admin detail page** rather than two separate screens — a platform admin managing a reseller relationship needs sub-tenant list and markup config together, not as separate navigation targets.

## Honest gaps

- **No live Razorpay/Stripe checkout.** `createCheckoutSession` and `cancelSubscription` throw `not_configured` — this environment has no merchant account credentials. Everything downstream of checkout (invoice math, GST, coupons, usage caps, reseller markup) is fully real and tested; only the actual money-collection step is stubbed, following the same pattern as Exotel/Deepgram/Sarvam (Phase 4), DND registries (Phase 5), and Calendar OAuth (Phase 7).
- **Webhook signature verification IS real** (both Razorpay's HMAC-SHA256 and Stripe's timestamped-payload scheme need only the shared secret), so the webhook routes are ready the moment checkout starts producing real provider subscription/invoice ids — they are not themselves a gap.
- **Usage-cap throttling is not synchronous.** The monitor job checks every 4 hours, not at the moment of spend — a `throttle`-action cap can be briefly exceeded before the block takes effect. This is stated in the usage settings screen's own copy rather than implied as real-time enforcement.
- **No plan self-service upgrade/downgrade flow.** A tenant can see its plan and invoices but cannot change plans from the UI yet — that action needs the same checkout flow blocked on live credentials above.

## What the next phase needs

- Phase 9 (Hardening) should treat the payment webhook routes as security-sensitive surfaces worth explicit pen-test coverage once real credentials land, given they resolve to service-role writes on `subscriptions`/`invoices`.
- Whoever wires up live Razorpay/Stripe should start from `packages/providers/src/payments/{razorpay,stripe}.ts` — the constructors, error types, and webhook parsing are already in place; only `createCheckoutSession`/`cancelSubscription` need real HTTP calls.
- A plan upgrade/downgrade UI naturally follows once checkout exists — `subscriptions.plan_id` and the `plans` catalog are both ready for it.
