# AI Revenue OS — Gap Analysis & Build Sequence

**Reviewed:** 4 August 2026
**Scope:** what is missing, what to add, and in what order — so that build effort maps to revenue rather than to feature count.

---

## 0. One-paragraph verdict

Architecturally this is a serious, well-built product: pnpm/turbo monorepo, 22 migrations, RLS multi-tenancy with a CI isolation suite, a genuine provider abstraction (Exotel / Deepgram / Sarvam / Meta Cloud / Razorpay / Stripe / Resend all swappable behind interfaces), a three-plane split (web / worker / media), DLT + DND + DPDP compliance surfaces, usage metering with pre-spend caps, reseller markup, 12 industries, a public marketing funnel, and 20 test files under CI. Phases 0–10 are complete.

**It cannot take money.** `packages/providers/src/payments/razorpay.ts` and `stripe.ts` both throw `not_configured` — the schema, GST invoicing, coupons, plan catalogue and usage metering are all real, but no credential is wired, so there is no path from a `trialing` tenant to a paying one. Everything in §1 below exists because of that single fact: the highest-value work right now is not a feature.

---

## 1. Verified gaps (checked against the code, not the docs)

### 1.1 Revenue-blocking — nothing ships until these are done

| # | Gap | Evidence | Effort |
|---|---|---|---|
| A1 | **Live payment checkout** — Razorpay and Stripe both throw `not_configured` | `packages/providers/src/payments/{razorpay,stripe}.ts:32,43,53` | 3–5 d |
| A2 | **Plan change / upgrade / downgrade flow** — plan is fixed at whatever was chosen at signup; no upsell or downgrade path exists | Phase 10 summary, "Honest gaps" | 3–4 d |
| A3 | **Terms of Service + Privacy Policy pages** — `(marketing)/` contains only `layout.tsx`, `page.tsx`, `pricing/`. The signup form links to both with nothing behind either link | `apps/web/src/app/(marketing)/` | 1 d |
| A4 | **Voice latency never validated against real audio** — `packages/core/src/voice/{latency,turn-state,voicemail}.ts` are implemented and unit-tested, but the ≤1200 ms p95 target has never been measured on a live Exotel media stream | R1 in `docs/architecture/05-roadmap-and-risks.md`, severity **High** | 1 wk spike |

**A3 is deceptively important.** Three separate external approvals are blocked on having real ToS and Privacy pages: Meta WhatsApp Business verification, Razorpay merchant onboarding, and (later) Play Store / App Store submission. One day of work unblocks three multi-week external processes — do it first, in parallel with A1, so the approval clocks start running.

**A4 is the one that can invalidate the plan.** The risk register itself says: do a one-week spike before committing further to voice. That spike has not happened. If p95 lands above ~1500 ms the voice product needs replanning, and the cost of learning that now versus in three months is the entire difference.

### 1.2 Conversion-blocking — the funnel leaks without these

| # | Gap | Why it matters |
|---|---|---|
| B1 | **Google / Outlook Calendar OAuth not implemented** — `settings/calendar/page.tsx` honestly documents this itself | The AI qualifies a lead and then has nowhere to put the meeting. Booking is the conversion event; without it the product stops one step short of its own value proposition. |
| B2 | **No embeddable web chat widget or web-to-lead form** — leads arrive only via CSV import, manual entry, or API | A tenant's own website traffic never enters the system. This is the single largest silent leak in the funnel, and it is a small build relative to its impact. |
| B3 | **No inbound voice / missed-call handling** — the voice product is outbound-first (campaigns, dialer, retry) | In the Indian SMB market, "answer the calls you're currently missing" is materially easier to sell than "call more prospects," because the ROI arithmetic is obvious to the buyer without any explanation. |
| B4 | **No public try-before-signup demo** — sandbox infrastructure exists but is behind auth | Highest-leverage acquisition asset the codebase is one route away from having. |

### 1.3 Monetisation gaps — new revenue lines, not just features

| # | Gap | Upside |
|---|---|---|
| C1 | **No payment collection on behalf of the tenant** — Razorpay integration serves *our* subscription only; a tenant cannot collect from *their* customer | The AI is already booking appointments. Sending a UPI / payment link inside that same conversation cuts the tenant's no-show rate (typically ~40% → ~10%) and earns a 1–2% take rate on GMV. At scale this plausibly exceeds subscription revenue. Look at Razorpay Route. |
| C2 | **No review solicitation loop** | See §2 — this is the strongest strategic addition available and it reuses the existing campaign + WhatsApp engine. |
| C3 | **No referral mechanic** | Both ends of the loop (satisfied customer, and a channel to reach them) already exist in the data model. |
| C4 | **Reseller portal not activated** — markup logic and `parent_tenant_id` schema are built (Phase 8) but there is no reseller-facing surface | Channel sales scale faster than direct sales in this market. The expensive half is already done. |

### 1.4 Platform gaps

| # | Gap | Note |
|---|---|---|
| D1 | **No mobile app** — no `apps/mobile`, no Expo anywhere in the monorepo | The highest-value mobile screen is not a dashboard, it is `live/[id]/takeover-panel` — a business owner taking over an AI call from their phone while away from a desk. Use the sibling ClinicPing project's `patient-app/` Expo setup as a reference. |
| D2 | **No observability / APM** | For a latency-sensitive voice product, a silent latency regression is a silent churn event. Sentry + a p50/p95/p99 dashboard per tenant. |
| D3 | **Outbound webhook delivery not implemented** — schema exists, delivery does not | Blocks every Zapier / n8n / Make integration, which is how small tenants self-serve their own edge cases. |
| D4 | **`prompt_templates` has one consumer** — new-employee script generation only; the onboarding wizard's first generation pass does not read the library | Small, self-contained follow-up (Phase 10 summary). |
| D5 | **No per-conversation margin attribution** | Usage caps protect against overrun, but there is no view of realised gross margin per tenant per channel. Needed before pricing can be set with confidence rather than guessed. |

---

## 2. Dhanda AI-inspired additions — what to take and what to leave

**What Dhanda AI is:** Ezo Technologies' mobile-first AI marketing app for local businesses — Google Business Profile analysis and Maps ranking score, review management, AI social post generation for Facebook/Instagram, festival/offer content. 10,000+ businesses, 4.8★, free download.

**Relationship to this product:** Dhanda is **top of funnel** (help customers find you). AI Revenue OS is **bottom of funnel** (convert whoever arrived). They are complementary, not competitive — which is exactly why only a narrow slice is worth importing.

### ✅ Take these four

**T1 — AI review reply drafting**
A Google review is just a conversation on a different channel. The conversation engine, grounding enforcement, knowledge-base retrieval and human-approval inbox are all already built. This is a new channel adapter, not a new subsystem: GBP API surfaces a new review → the engine drafts a grounded reply → the owner approves in `(app)/inbox` → post. **Effort: 1–2 weeks.** Requires Google Business Profile API access + OAuth.

**T2 — Review solicitation loop  ← the strategic centrepiece**
Read this one carefully, because it is where the two products stop being comparable.

Dhanda does not know who your customers are. It analyses your public profile. **AI Revenue OS knows exactly who called, who converted, who attended, and how they sounded** — sentiment analysis is already built in `packages/core/src/intelligence/sentiment.ts`.

So: conversation or appointment completes → a scheduled WhatsApp message goes out with a direct Google review link. Reviews are the primary driver of Maps ranking, which means this product delivers Dhanda's core *outcome* better than Dhanda can, using first-party customer data Dhanda has no access to. Built entirely from the existing campaign engine plus the WhatsApp provider — no new subsystem.

> ⚠️ **Compliance, non-negotiable:** Google prohibits *review gating* — you may not solicit only from customers you expect to be positive. Send to everyone. Use sentiment for an internal alert instead (unhappy customer → immediate owner notification), never as a filter on who gets asked.

**T3 — Free Google Business Profile audit  ← acquisition hook**
Prospect connects their GBP → receives a score plus a concrete checklist ("12 photos missing, 3 reviews unanswered, primary category is wrong"). Read-only API, cheap to build.

Its value is not as a feature but as a **lead magnet that doubles as the public demo (B4)**: deliver real value before signup, then convert. Two gaps closed with one build.

**T4 — Festival / occasion campaign templates**
Pre-built WhatsApp campaign templates for Diwali, Eid, Holi, New Year, with offer slots. Very high perceived value in the Indian market, near-zero engineering cost on top of the existing campaign engine. No Instagram dependency.

### ❌ Leave these

**AI social posting (Instagram / Facebook publishing).** This is Dhanda's core and a poor fit here. Different job-to-be-done (content production vs. conversation), real per-image generation cost, a separate Meta Graph app review, and ongoing operational burden. This product's promise is "an AI employee that talks to your customers and closes business," not "a content factory." Revisit only if paying customers ask for it — and only after there are at least twenty of them.

**Maps rank tracking via grid scraping.** Expensive, fragile, and in a grey area of Google's terms. Skip.

### One thing to internalise from Dhanda

Dhanda has 10,000 businesses because the app is free and Ezo already owned a billing-machine customer base to distribute into — **not** because of feature count. Distribution won, features didn't. The lesson for this roadmap is that T3 (free audit as a lead magnet) is worth more than any five features from §1.3.

---

## 3. Full business-funnel coverage map

Every stage a local business actually goes through, and where this product stands today.

| Stage | Status | Owning gap |
|---|---|---|
| Get found (SEO / Maps / social / ads) | ❌ Not covered | T3 (partially) — otherwise deliberately out of scope |
| Capture lead (website, WhatsApp, missed call, form) | ⚠️ Partial — import/API only | B2, B3 |
| Qualify, nurture, follow up | ✅ Strong | — |
| Voice conversation | ⚠️ Built, unvalidated on real audio | A4 |
| Book the meeting / appointment | ❌ No external calendar sync | B1 |
| Collect payment from the end customer | ❌ Not covered | C1 |
| Deliver / fulfil | — Out of scope | — |
| Retain, recall, repeat | ⚠️ Campaign engine exists; recall logic doesn't | — |
| Reviews & reputation | ❌ Not covered | T1, T2 |
| Referral | ❌ Not covered | C3 |
| Report & improve | ✅ Strong (analytics, insights, A/B, learning loop) | — |
| Bill the tenant | ⚠️ Fully built, not wired | A1, A2 |

---

## 4. Build sequence

Ordered so that each block either unblocks revenue or unblocks the next block. Resist reordering by what is most interesting to build.

### Sprint 1 — Weeks 1–2: "be able to get paid"
**No new features. None.**

1. ✅ **A3** Terms + Privacy pages *(plus Refunds and Contact — Razorpay's review requires all four)*
2. ✅ **A1** Razorpay live Subscriptions checkout + webhook + `trialing` → `active` transition
3. ⬜ **A4** Voice latency spike on real Exotel audio — measure p95, write the result into `docs/`
4. ✅ **A2** Plan change / upgrade / downgrade flow

Items 1, 2 and 4 are implemented — see `docs/SPRINT-1-BILLING-AND-LEGAL.md` for what changed, the design decisions, and the **seven manual steps** still required before a rupee can be collected (fill `LEGAL_ENTITY`, legal review, apply migration 0023, create the plans in Razorpay, set env vars, register the webhook, test end to end).

Item 3 is deliberately still open: it needs real Exotel audio, not code.

**Exit gate:** a stranger can sign up, pay, and be provisioned without anyone intervening manually. Voice p95 is a number in a document rather than an assumption.

### Sprint 2 — Weeks 3–4: "get the first paying customer"
5. ⬜ Onboard **one** paying tenant. Manually if necessary. Watch every step they take.
6. ✅ **B1** Google Calendar OAuth *(Outlook deferred, per the Phase 0 decision)* — see `docs/SPRINT-2-CALENDAR-AND-BOOKING.md`
7. ⬜ **B4 + T3** Free GBP audit as the public pre-signup demo

> **Correction to this document.** B1 was recorded above as "the AI qualifies a lead and then has nowhere to put the meeting." That understated it. `book_meeting` was declared and validated but **never executed** — no `meetings` row was ever written, so the AI could confirm a booking that existed nowhere. Fixed in Sprint 2 alongside the OAuth work.
>
> Item 7 depends on Google Business Profile API access, which needs an application. **Start that application and Google's OAuth verification now** — both take weeks and neither is on the critical path for code.

**Exit gate:** one tenant has paid real money and completed one AI-booked, calendar-synced meeting. Their feedback — not this document — sets the next sprint.

### Sprint 3 — Weeks 5–8: "make the funnel airtight"
8. **B2** Embeddable web chat widget + web-to-lead form
9. **T2** Review solicitation loop *(highest ROI item in the whole document)*
10. **T1** AI review reply drafting
11. **B3** Inbound voice / missed-call rescue
12. **T4** Festival campaign template pack

### Sprint 4 — Weeks 9–12: "new revenue lines + scale"
13. **C1** Payment collection on behalf of tenants (Razorpay Route) — take rate
14. **D1** `apps/mobile` (Expo) — live calls, human takeover, notifications, ROI numbers
15. **C4** Reseller portal activation — channel sales
16. **D2** Observability / APM
17. **D3** Outbound webhook delivery
18. **C3** Referral loop

### Deferred, deliberately
AI social posting · Maps rank tracking · Outlook / Zoom / Teams calendars · multi-region deployment · pen-test · **D4** (`prompt_templates` in the onboarding wizard) · **D5** (margin attribution — do it before the next pricing revision, not before the first customer)

---

## 5. Standing risk: scope creep

`docs/architecture/05-roadmap-and-risks.md` lists **R6 — "Scope creep back toward 75 screens," severity High**, with the mitigation: *written phase gates; this document as the contract.*

That risk is live right now. The product is not failing for lack of features; it is at zero revenue because checkout throws `not_configured`. Every item in §2 and §3 is real and worth building — and every one of them is worth less than Sprint 1.

**Rule for this roadmap:** nothing from Sprint 3 onward starts until the Sprint 2 exit gate is met. If an item feels urgent before then, add it here as a note rather than to the branch.
