# AI Revenue OS — Implementation Roadmap & Risk Register

**Phase 0 deliverable.**

---

## 1. Pilot industry selection

Per brief §1, two pilot industries for Phases 1–3. Recommendation: **Real Estate + Coaching/Education**, as the brief suggests, for concrete reasons:

- Both have **high-intent inbound leads** that go cold without fast follow-up — the clearest ROI story for an AI that responds in seconds.
- Both are **India-heavy**, matching Exotel + Sarvam + DLT + Razorpay.
- Both have **simple, stable product catalogs** (a property listing, a course) — knowledge bases that don't churn daily.
- Both are **multilingual** (Hindi/English code-switching), which stress-tests the language pipeline early rather than late.
- Critically, they differ enough in sales motion (high-value/slow vs. low-value/fast) to prove the core system really is industry-agnostic. Two similar industries would prove nothing.

---

## 2. Phase plan

Estimates assume 2 full-stack engineers + 1 designer, part-time PM. They are ranges because provider approval timelines are outside our control.

### Phase 0 — Architecture & Design ✅ *complete*
Documents 01–05 + design system + screen inventory.
**Exit:** stakeholder sign-off on the scope reduction in §11 of doc 01.

### Phase 1 — Foundation · 3–4 weeks
Monorepo, CI, Supabase project. Migrations 0001–0004. Auth (email/password, verification, reset). Tenant provisioning. RLS + **the isolation test suite** (this is Phase 1 work, not Phase 9 work — retrofitting it later means auditing every table written in between). Super Admin shell: tenant list/detail, suspend/activate, impersonation with audited reason. App shell: nav rail, ticker component (static data), design tokens. Screens 3–7, 17, 54–56, 60–61.

**Exit:** two tenants provably cannot see each other's data, verified by a green CI suite; an admin can impersonate and the audit log shows it.

### Phase 2 — Onboarding + Knowledge Base · 5–6 weeks
Migrations 0005–0007. Onboarding wizard (screens 8–16 + email domain step). Website crawler (robots-respecting). Document extraction: PDF, DOCX, PPTX, XLSX, HTML. Chunking + embeddings + hybrid retrieval. AI generation of FAQs/scripts/objections/templates. Sandbox mode infrastructure. Channel state machine. Screens 24–29.

**Risk:** document extraction quality varies wildly by source. Scanned PDFs need OCR — **out of scope for Phase 2**; show a clear "this looks like a scanned document, text couldn't be extracted" error rather than silently indexing nothing.

**Exit:** a new tenant completes onboarding in under 30 minutes and their AI answers a question correctly from an uploaded PDF, in sandbox.

### Phase 3 — First AI Employee: WhatsApp + Email · 5–6 weeks
Migrations 0008–0009. Conversation engine (channel-agnostic core). Lead memory. Intent scoring, sentiment, objection detection. Grounding enforcement + confidence threshold. Tool calling. Prompt versioning + rollback. WhatsApp Cloud API + email sending. Outbound compliance guard. Unified inbox. Screens 19–22, 33–34, 41.

**Exit:** a real lead has a full WhatsApp conversation with an AI employee, memory persists across sessions, no ungrounded claims in 50 sampled turns, and every send passed the guard.

### Phase 4 — Voice · 6–8 weeks *(highest risk)*
Media plane service. Exotel integration + media streaming. Deepgram STT streaming. Sarvam TTS with cancellation. Turn-taking state machine, barge-in, voicemail detection. Recording + consent disclosure. Latency instrumentation. Screens 38–40.

**Do a 1-week spike before committing to the full phase**: prove ≤1200ms p95 on a single hardcoded call path with real Exotel audio. If that fails, the entire voice phase needs replanning, and it is far cheaper to learn that in week one than week six.

### Phase 5 — Compliance · 3–4 weeks
DLT registration flow, DND scrubbing + cache, WhatsApp template lifecycle UI, consent capture/storage, DPDP/GDPR export + erasure tooling. Screens 53, 70.

*Note: guard logic and channel states are built in Phases 2–3; this phase builds the customer-facing management surfaces and the external integrations.*

### Phase 6 — CRM, Campaigns, Leads · 4–5 weeks
Migration 0010. Campaign engine + dialer + retry. Lead import with field mapping + duplicate detection/merge. Deals kanban, tasks. Human takeover queue + notifications. Screens 30–32, 35–37.

### Phase 7 — Analytics & Insights · 4–5 weeks
Rollup pipeline, analytics screens, AI insights engine, learning loop with human approval, A/B testing, CEO dashboard, calendar integration. Screens 18, 23, 42–49.

### Phase 8 — Billing & Usage · 4–5 weeks
Migrations 0011–0012. Razorpay + Stripe. Usage metering, caps, throttling. GST invoicing. Coupons. Reseller/white-label. Screens 50–52, 59, 63, 69, 71–72.

### Phase 9 — Hardening · 3–4 weeks
Security audit, pen-test remediation, load testing, secrets vault migration, multi-region readiness, full observability, runbooks, docs. Screens 57–58, 64–68.

### Phase 10 — Multi-industry · 3–4 weeks
Industry template library, open onboarding, marketing + pricing pages, self-serve signup. Screens 1–2, 62.

**Total: ~10–12 months to full brief. MVP (Phases 0–4): ~5–6 months.**

---

## 3. Consolidated risk register

| # | Risk | Sev | Phase | Mitigation | Early warning |
|---|---|---|---|---|---|
| R1 | Voice latency > 1200ms | **High** | 4 | Week-1 spike; sentence-level TTS streaming; regional nodes; fallback to text channels | Spike p95 > 1500ms |
| R2 | Cross-tenant leak via service role | **Crit** | 1 | `TenantScopedClient`, lint ban, CI isolation suite from day one | Any raw service client in review |
| R3 | AI hallucinates price/claim | **High** | 3 | Grounding threshold, claim verification, per-employee grounding metric | Grounding rate < 95% |
| R4 | Meta/DLT rejections stall customers | Med | 2,5 | Sandbox-first; in-app rejection reasons; template pre-linting | > 30% first-submission rejection |
| R5 | Telephony abstraction leaks | Med | 4 | Design interface against Exotel **and** Twilio docs together | Provider types in `core` |
| R6 | Scope creep back toward 75 screens | **High** | all | Written phase gates; this document as the contract | Unplanned screens in a sprint |
| R7 | Document extraction quality | Med | 2 | Explicit unsupported-format errors; no silent failure; OCR deferred | Indexed docs with < 100 chars |
| R8 | Learning loop degrades prompts | Med | 7 | Human approval required; versioned; one-click rollback | Conversion drop after promote |
| R9 | Provider cost overrun per tenant | Med | 8 | Caps enforced pre-spend at the guard | Tenant > 80% cap mid-cycle |
| R10 | India-only assumptions block intl. | Low | 10 | Country-conditional compliance from schema day one | — |
| R11 | Supabase Edge Function limits | Med | 2 | Long work already lives in worker plane | Function timeout errors |
| R12 | Multilingual code-switching quality | Med | 3 | Test Hindi/English mixing in pilot; Sarvam is chosen for this | Pilot user complaints |

---

## 4. Decisions I'm flagging for your confirmation

These are judgment calls I made in Phase 0. Each changes the plan materially if you disagree:

1. **Three-plane architecture** (Supabase + media + worker) instead of Supabase alone. Necessary for voice; adds ops burden. *Alternative: text-only product, no media plane — much simpler, but drops the headline feature.*

2. **MVP = 28 screens, not 75.** The full inventory remains as roadmap.

3. **Phase 3 ships WhatsApp *and* Email**, not one. They share the entire engine; the marginal cost of the second is small and email can go live same-day while WhatsApp waits on Meta.

4. **Steel `#565B66` lightened to `#A8ADB8` for body text** — the brief's value fails WCAG AA on Deep Slate. Steel is retained for borders as specified.

5. **A/B testing deferred to Phase 7.** Pilot tenants won't have the volume for significance; shipping it early produces misleading results, which is worse than not having it.

6. **Email domain setup added to onboarding** (step 11b), from the setup guide.

7. **RLS isolation tests are Phase 1**, not Phase 9 hardening. Retrofitting tenant isolation is how leaks happen.

8. **Google Calendar only** for MVP; Outlook/Zoom/Teams deferred.

---

## 5. Phase 0 exit checklist

- [x] System architecture — `01-system-architecture.md`
- [x] Database schema + RLS — `02-database-schema.md`
- [x] API & webhook contracts — `03-api-contracts.md`
- [x] Monorepo structure — `04-folder-structure.md`
- [x] Roadmap & risks — this document
- [x] Design system — `design/01-design-system.md`
- [x] Screen inventory + wireframes — `design/02-screen-inventory.md`
- [ ] **Stakeholder sign-off on §4 decisions** ← blocks Phase 1
