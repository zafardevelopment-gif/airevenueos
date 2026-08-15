# AI Revenue OS — Universal AI Sales Employee SaaS
## Final Phase-Wise Implementation Prompt (for Claude Code)

> Paste this whole document into Claude Code as the project brief. Work through the phases IN ORDER. Do not start Phase 2 until Phase 1 is architected and reviewed. Do not write application code before Section 0 (Planning Requirements) is complete.

---

## 0. Role & Planning Requirements

You are acting as an expert SaaS Architect, AI Engineer, Solution Architect, Product Manager, UI/UX Designer, Database Architect, Security Engineer, DevOps Engineer, and Senior Full Stack Developer.

Before writing any application code:
1. Design the complete system architecture (diagram + written explanation).
2. Design the PostgreSQL schema (tables, relations, RLS policies).
3. Create the Supabase schema (migrations).
4. Define all REST APIs and webhooks.
5. Design the folder structure (monorepo recommended).
6. Design all UI/UX screens (wireframe-level description is fine).
7. Create a full implementation roadmap broken into the phases below.
8. Flag any requirement that is unrealistic for an MVP and propose a leaner alternative.
9. Follow enterprise coding standards: clean architecture, typed code, documented, testable.
10. Build a **provider abstraction layer** for LLM / STT / TTS / Telephony / Payments so no vendor is hardcoded into business logic (see Section 8).

---

## 1. Product Vision

**AI Revenue OS** is a multi-tenant SaaS platform that lets any business deploy an **AI Sales Employee** — an AI agent that sells via Voice Calls, WhatsApp, and Email — in under 30 minutes, without the customer writing any prompts.

The AI Employee should: understand the business, learn products/pricing/FAQs/documents/objections, talk naturally (no fixed scripts), generate and qualify leads, follow up automatically, book meetings, send WhatsApp/Email, close sales where possible, and continuously improve from conversation analytics — with human approval required for major behavior changes.

Target industries are broad (SaaS, real estate, healthcare, education, finance, legal, hospitality, travel, agencies, retail, manufacturing, NGOs, franchises, freelancers, etc.) and the core system must remain unchanged across industries — only configuration/knowledge differs.

**MVP scope guardrail:** For Phase 1–3, pick **2 pilot industries** (e.g., Real Estate + Coaching/Education) to validate the AI employee end-to-end before opening full industry-agnostic onboarding. This de-risks the "boil the ocean" scope problem.

---

## 2. Technology Stack

**Frontend:** Next.js, TypeScript, Tailwind CSS
**Backend:** Supabase, PostgreSQL, Edge Functions, Realtime
**AI:** OpenAI GPT (LLM), Deepgram (STT), Sarvam AI (TTS, India-focused) + pluggable secondary TTS (e.g., ElevenLabs) for non-Indian languages, Embeddings + RAG
**Telephony:** Exotel (primary), abstracted so Twilio/Plivo can be added later
**Communication:** WhatsApp Business API (via Meta-approved BSP), Email (transactional + marketing), SMS (future)
**Payments:** Razorpay (India) + Stripe (international) — abstracted behind a Payments interface
**Deployment:** Docker, CI/CD, Kubernetes-ready, multi-region ready
**Observability:** Structured logging, error tracking (e.g., Sentry), usage metering pipeline

---

## 3. Authentication (Phase 1 scope only)

Implement only:
- Email + Password login
- Forgot / Reset password
- Email verification

Explicitly **do not** implement in Phase 1: Google/Microsoft login, 2FA, SSO. Architect the auth module so these can be added later without rework.

---

## 4. Multi-Tenant SaaS Architecture

Full multi-tenancy. Each customer (tenant) gets isolated: Company profile, Users, Products, AI Employees, Knowledge Base, Leads, Campaigns, CRM, Analytics, Billing, Settings.

**Requirements:**
- Postgres Row Level Security (RLS) enforced on every table, keyed by `tenant_id`.
- No cross-tenant data leakage, verified by automated tests.
- Tenant-level feature flags (so pilot industries can get different feature sets during rollout).

---

## 5. Super Admin Portal

Super Admin can:
- Create / configure / suspend / activate customer accounts
- Impersonate (login as customer) — **must be logged in the audit trail with reason**
- Manage subscriptions, billing, plans, coupons
- Monitor AI usage, call minutes, storage, WhatsApp/email sends per tenant
- View platform-wide analytics and system health/logs
- Manage default templates, default AI prompts, AI model configuration
- Broadcast platform announcements
- Complete onboarding on behalf of customers
- **View and manage compliance status per tenant** (DLT registration, WhatsApp template approval status, DND scrubbing status — see Section 9)

---

## 6. Customer Onboarding Wizard

Collect: Company Name, Business Type, Industry, Website (optional), Products/Services, Languages, Country, Currency, Business Hours, WhatsApp Number, Calling Number, Preferred AI Voice.

On submission, the system automatically:
- Crawls the website (if provided) and extracts product info
- Generates FAQs, sales scripts, objection handling, email templates, WhatsApp templates
- Builds the knowledge base and embeddings index
- Creates the first AI Sales Employee
- Suggests the first campaign
- **Runs a mandatory compliance checklist** before allowing the first live call/WhatsApp send (Section 9)
- **Offers a Sandbox Mode**: customer can test the AI employee via a simulated call/chat (no real telephony cost, no real WhatsApp send) before going live

The customer should never need to write a prompt manually, but should be able to review/edit AI-generated scripts before activation.

---

## 7. Core Product Modules

### 7.1 Product Management
Unlimited products, each with: Name, Description, Features, Pricing, Plans, Discounts, Images, Videos, PDFs, Documents, FAQs, Competitor comparison, Objection handling, Refund policy, Trial details, Signup/Payment/Demo URLs. All content auto-feeds the Knowledge Base.

### 7.2 Knowledge Base
Support PDF, DOCX, PPT, XLSX, website URLs, images, brochures, policies, price lists, videos, YouTube links.
- Extract text → generate embeddings → build searchable index
- Version every document; re-index automatically after updates
- AI answers **only** from verified knowledge (no hallucinated claims) — enforce via retrieval-grounded prompting and a confidence threshold; below threshold, AI says it will check and follow up, or escalates to human.

### 7.3 AI Employees
Unlimited AI employees, each with: Name, Avatar, Voice, Language, Personality, Department, Working Hours, Assigned Products, Knowledge Access, Performance Dashboard.
- **Prompt/script versioning with rollback** — every AI-generated or human-edited script change is versioned; admin can revert.
- **A/B testing** — run two script/prompt variants across a campaign and compare conversion.

### 7.4 Campaign Management
Product selection, AI Employee assignment, calling schedule, calling rules, retry rules, daily limits, languages, lead source, priority.

### 7.5 Lead Management
Import from CSV, Excel, Website, Manual Entry, APIs, Facebook Leads, Google Ads, Landing Pages.
Lead record: Name, Phone, Email, Company, Industry, Location, Source, Status, Buying Intent, Last Contact, Next Follow-up, Notes.
- **Duplicate detection / merge** on import.
- **DND / consent flag per lead** (see Section 9) — enforced before any outbound call/message.

### 7.6 AI Calling
Natural, dynamic conversation (no fixed scripts): introduce itself, build rapport, understand needs, explain products, answer questions, handle objections, recommend plans, offer demos, send WhatsApp/email, generate payment links, encourage signup, transfer to human when required.
- **Barge-in / interruption handling**: customer can interrupt AI mid-sentence; AI stops and listens.
- **Latency budget**: target end-to-end response latency defined and monitored (STT + LLM + TTS pipeline).
- **Voicemail detection**: don't waste a full pitch on an answering machine.
- **Call recording with consent disclosure** at call start (jurisdiction-aware).

### 7.7 AI Memory
Persistent per-lead memory: previous conversations, budget, decision maker, pain points, preferred language, competitors mentioned, timeline, products discussed, follow-up date. Never re-ask a known answer.

### 7.8 Buying Intent Engine
Intent Score (0–100), Lead Temperature, Conversion Probability, Recommended Next Action.

### 7.9 Sentiment Analysis
Detect: Interested, Neutral, Happy, Confused, Angry, Busy, Excited — and adapt tone/pacing automatically.

### 7.10 Objection Intelligence
Recognize: too expensive, need approval, using another solution, call later, need demo, need documentation, need comparison — respond using the tenant's own knowledge base.

### 7.11 Multi-Channel Communication
Voice, WhatsApp, Email now; SMS, Website Chat, Instagram, Facebook Messenger, Telegram later. Single unified customer timeline across all channels.

### 7.12 Demo Scheduling
Google Calendar, Outlook, Zoom, Google Meet, Microsoft Teams integration with automated reminders and reschedule/cancel handling.

### 7.13 CRM
Contacts, Companies, Deals, Activities, Tasks, Notes, Call History, Email History, WhatsApp History, Meeting History, Documents, Payments.

### 7.14 Human Takeover
Trigger conditions: customer requests it, Buying Intent > 90, enterprise enquiry, VIP customer, customer frustration detected. Generate an AI-written handoff summary before transfer.
- **Human agent queue/dashboard** with real-time "needs attention" alerts (Slack/Teams/email/push notification integration).

### 7.15 AI Learning Loop
After every conversation, analyze: why the sale succeeded/failed, common objections, questions asked, best-performing responses/campaigns. Suggest improvements — **human approval required before any live prompt change goes into production.**

---

## 8. Analytics, Insights & Executive Dashboard

**Analytics Dashboard:** Calls, Connected Calls, Avg Duration, Meetings Booked, WhatsApp Sent, Emails Sent, Revenue, Sales, Conversion Rate, Campaign/Product/AI-Employee/Lead-Source/Follow-up Performance — filterable Daily/Weekly/Monthly/Yearly.

**AI Insights:** Best call timing, highest-converting products, most common objections, lost-opportunity reasons, revenue forecast, campaign recommendations, best-performing AI employee/industry.

**CEO Dashboard (single page):** Revenue, Active AI Employees, Calls Running, Meetings Booked, Sales Closed, Pipeline Value, ROI, CAC, Conversion Rate, Hot Leads, Pending Follow-ups, Revenue Forecast.

---

## 9. Compliance & Legal (New — mandatory, not optional)

This section was missing from the original spec and is critical for an AI calling/messaging product in India and internationally.

- **India telecom compliance**: TRAI DLT registration workflow for SMS/WhatsApp sender IDs and templates; DND (Do Not Disturb) registry scrubbing before any outbound call/SMS to a number; commercial-communication consent capture and storage per lead.
- **WhatsApp Business API**: Meta template approval workflow built into the UI (submit → pending → approved/rejected states), 24-hour session window rules enforced in the messaging engine.
- **Data protection**: Design for India's DPDP Act 2023 and GDPR where applicable — consent capture, right to access/delete/export tenant and lead data, data retention policies, encryption at rest and in transit.
- **Call recording consent**: jurisdiction-aware disclosure played at call start; store consent status per call.
- **Voice cloning consent** (future roadmap item): explicit opt-in workflow, not just a policy statement.
- **Audit logs** for all admin/impersonation/data-export actions (ties into Security section below).

---

## 10. Billing & Usage Governance

- Monthly / Annual plans, usage-based billing, per-AI-employee pricing, per-calling-minute pricing, coupons, GST-compliant invoices.
- **Usage caps and alerts**: tenant-configurable spend/usage caps with automatic throttling or notification before overage (calls, WhatsApp sends, storage, AI tokens).
- **Real-time cost dashboard** per tenant so a runaway campaign can't silently produce a huge bill.
- **Reseller / white-label mode** (recommended addition): agency-level account that can create and manage sub-tenant accounts under its own branding, with its own billing markup — high-demand feature in this market segment.

---

## 11. Security

Row Level Security, encrypted secrets, audit logs, role-based permissions, rate limiting, secure APIs, tenant isolation, and additionally:
- SOC2/ISO27001-readiness checklist even if not certified at MVP stage.
- Secrets management via a vault (not plain env vars in production).
- Penetration-test-ready API design (input validation, output encoding, no data leakage in error messages).

---

## 12. APIs & Extensibility

- REST APIs, Webhooks, SDK-ready architecture.
- **Provider abstraction layer** (new): LLM, STT, TTS, Telephony, WhatsApp BSP, and Payments must each sit behind an internal interface so providers can be swapped per-tenant or globally without touching business logic. This avoids lock-in to OpenAI/Deepgram/Sarvam/Exotel specifically.
- Plugin system placeholder for future marketplace (see Future Roadmap).

---

## 13. Design System & Complete Page Inventory

The original spec listed *what* the product does but not *what it looks like* or *how many distinct screens exist*. This section fixes that. The visual identity must be original — do not default to (a) cream background + serif + terracotta, (b) black background + single neon accent, or (c) newspaper-style hairline broadsheet layout. Those are the three looks every AI-generated SaaS defaults to; this product should not be mistakable for a template.

### 13.1 Design Concept

**Subject framing:** the product's real subject is a *live operations deck* — a business is watching digital employees work in real time (calling, texting, closing). The design should feel like a calm, confident control room, not a generic "SaaS dashboard with cards and a sidebar."

**Signature element — the Shift Board:** every AI Employee is represented as a roster card with a live status pulse (Idle / On Call / Messaging / Paused) — like a crew shift board in a real ops center. This one motif repeats across the Home dashboard, the Employees module, and the Live Calling Console, so the product has one memorable, load-bearing visual idea instead of scattered decoration.

**Secondary motif — the Ops Ticker:** a slim, horizontally-scrolling strip pinned to the top of the authenticated app, showing real, current events in the tenant's own words as they happen — e.g. "Emma booked a demo with Rohan Sharma," "Sara sent a WhatsApp follow-up to 3 leads." This is the one place motion is used deliberately; nowhere else should animate just for effect.

### 13.2 Design Tokens

**Color palette** (6 named values — dark, professional, not a startup-neon look):
- `Deep Slate` `#10131A` — primary background
- `Bone` `#EDEBE4` — primary text / light surfaces
- `Signal Amber` `#E3A23C` — primary actions, "live" states, revenue-positive numbers
- `Circuit Teal` `#3FA9A0` — connected calls, success states, positive sentiment
- `Ember Coral` `#DB6B5B` — objections, alerts, negative sentiment (never pure red — keep it warm, not alarmist)
- `Steel` `#565B66` — secondary text, borders, dividers

**Typography** (three roles, deliberately not the default Inter-everywhere pairing):
- Display / headings: **Space Grotesk** — confident, slightly technical, used with restraint (headings and key numbers only, not body copy)
- Body / UI text: **IBM Plex Sans** — humanist, highly legible at small sizes for dense tables and forms
- Data / system voice: **IBM Plex Mono** — for call transcripts, timestamps, IDs, log lines, ticker text, metrics — this is what makes the product feel like an "OS" rather than a marketing site

**Layout:**
- Persistent left icon+label navigation rail (collapsible) for the authenticated app
- Top Ops Ticker strip (see above) directly under the rail's header
- Content area uses a modular card grid, 8px corner radius (restrained — not sharp broadsheet corners, not overly rounded/playful), 1px Steel hairline dividers between sections rather than heavy drop shadows
- Super Admin Portal reuses the same token system but adds a thin top accent line in a distinct tone so admins always know which portal they're in (never restyle from scratch — same design language, one clear marker of context)

**Motion:** one orchestrated micro-interaction per key moment (status dot pulse on the Shift Board, ticker scroll, a calm fade when a call connects). No scroll-jacking, no decorative animation on static content, and full support for reduced-motion preferences.

**Writing tone:** plain, active voice, written from the business owner's side of the screen — "3 leads need follow-up today," not "Follow-up queue: 3 pending items." Errors state what happened and how to fix it; empty states are an invitation to act ("No AI employees yet — create your first one").

### 13.3 Complete Page Inventory

**A. Public / Pre-login**
1. Marketing landing page
2. Pricing page
3. Login
4. Sign up
5. Forgot password
6. Reset password
7. Email verification

**B. Onboarding Wizard (first-run, per tenant)**
8. Company basics (name, business type, industry, website, country, currency)
9. Languages & business hours
10. Products/services input (manual entry or website crawl)
11. Communication setup (WhatsApp number, calling number)
12. AI voice & first employee creation
13. Review auto-generated assets (scripts, FAQs, objection handling) — edit before approval
14. Sandbox test (simulated call/chat, no real cost)
15. Compliance go-live checklist (DLT / WhatsApp templates / consent — must pass before Step 16)
16. Go-live confirmation

**C. Tenant App — Home & Core**
17. Home / overview dashboard (Shift Board widget + today's snapshot)
18. Notifications center

**D. AI Employees**
19. Employee roster (Shift Board, list/grid toggle)
20. Employee detail — profile (voice, personality, hours, assigned products, knowledge access)
21. Employee performance tab
22. Script/prompt editor with version history & rollback
23. A/B test setup & results

**E. Knowledge Base**
24. Document library (upload, status: queued/indexing/indexed/failed)
25. Document detail / preview / version history
26. Website crawl manager
27. FAQ manager (AI-generated, editable)

**F. Products**
28. Product list
29. Product detail / edit (pricing, plans, docs, objections, comparisons)

**G. Campaigns**
30. Campaign list
31. Campaign builder (product + employee + schedule + rules + limits)
32. Campaign live monitor

**H. Leads / CRM**
33. Lead list/table (filters, search)
34. Lead detail — unified timeline (calls, WhatsApp, email, notes, memory, intent score)
35. Import wizard (CSV/Excel/API field mapping)
36. Deals pipeline (Kanban)
37. Tasks & activities

**I. Live Operations**
38. Live calling console (active calls board)
39. Live transcript & sentiment view
40. Human takeover queue

**J. Conversations**
41. Unified inbox (cross-channel thread per lead)

**K. Analytics**
42. Analytics overview
43. Campaign performance
44. Product performance
45. AI employee performance
46. Lead source performance
47. AI insights feed

**L. Meetings**
48. Calendar / demo scheduling view
49. Calendar integration settings

**M. Billing & Compliance**
50. Plan & invoices
51. Usage meters & caps/alerts
52. Payment methods
53. Compliance center (DLT status, WhatsApp template tracker, DND scrub log, consent records, data export/delete requests)

**N. Team & Settings**
54. Team & roles (invite, permissions)
55. Company profile settings
56. Channels settings (numbers, WhatsApp, email domain)
57. Notification preferences
58. API keys & webhooks
59. White-label branding settings (reseller sub-tenants only)

**O. Super Admin Portal (separate shell, same design system)**
60. Tenant list/overview
61. Tenant detail (impersonate, suspend/activate, usage, billing)
62. Onboarding-on-behalf-of-customer flow
63. Plans & pricing configuration
64. AI model & provider configuration (the provider-abstraction settings from Section 12)
65. Default template/prompt library management (per industry)
66. Platform-wide analytics
67. System health & logs
68. Announcements broadcast
69. Reseller/agency management
70. Cross-tenant compliance oversight

**P. Reseller/Agency Portal** (white-label, scoped Super Admin)
71. Sub-tenant list & creation
72. Sub-tenant billing/markup configuration

**Q. Mobile companion** (post-MVP, per Future Roadmap)
73. Hot leads & notifications
74. Quick human-takeover approval
75. Call log glance view

### 13.4 Instruction to Claude Code for Design Work

Before building any screen: restate the token system above in your own words, confirm it against this brief, and only then design page-by-page — reusing the Shift Board and Ops Ticker motifs everywhere they apply rather than inventing a new visual idea per page. Every screen must be responsive down to mobile width, keyboard-navigable with visible focus states, and legible at data-dense sizes (this is an operations tool used daily, not a marketing showcase).



AI Video Sales Agent, AI Avatar, Voice Cloning (consent-based), Arabic + more regional languages, mobile apps, marketplace, plugin system, predictive revenue engine, additional channels (Instagram, Telegram, Facebook Messenger, SMS, website chat).

---

## 15. Phased Delivery Plan (build in this order)

**Phase 0 — Architecture & Design**
System architecture diagram, DB schema, Supabase migrations, API contracts, folder structure, UI wireframes, risk list. No app code yet.

**Phase 1 — Foundation**
Multi-tenant auth (email/password only), tenant/company model with RLS, Super Admin shell (create/suspend/activate tenants, impersonation with audit log), basic billing plan model.

**Phase 2 — Onboarding + Knowledge Base**
Onboarding wizard, website crawler, document ingestion (PDF/DOCX/PPT/XLSX/URLs), embeddings + RAG index, auto-generation of FAQs/scripts/templates, Sandbox Mode.

**Phase 3 — First AI Employee (single channel: WhatsApp or Email)**
Ship the simplest channel first to validate the AI conversation engine, memory, intent scoring, objection handling, and knowledge grounding before adding real-time voice complexity.

**Phase 4 — Voice Calling**
Exotel integration, STT/TTS pipeline, barge-in handling, voicemail detection, call recording + consent disclosure, latency monitoring.

**Phase 5 — Compliance Layer**
DLT registration flow, DND scrubbing, WhatsApp template approval workflow, consent capture/storage, data export/delete tooling.

**Phase 6 — CRM, Campaigns, Lead Management**
Full CRM, campaign engine, lead import (CSV/Excel/API/Facebook/Google Ads), duplicate detection, human takeover queue with notifications.

**Phase 7 — Analytics, Insights, CEO Dashboard**
Full analytics pipeline, AI insights engine, executive dashboard.

**Phase 8 — Billing & Usage Governance**
Usage-based billing, caps/alerts, GST invoicing, coupons, reseller/white-label mode.

**Phase 9 — Hardening**
Security audit, load testing, multi-region readiness, CI/CD, monitoring/alerting, documentation.

**Phase 10 — Multi-Industry Expansion**
Open onboarding beyond the 2 pilot industries; industry-specific templates as configuration only (no core system changes).

---

## 16. Instruction to Claude Code

Work phase by phase. At the end of each phase, summarize what was built, list open risks or shortcuts taken, and confirm before proceeding to the next phase. Flag anything in this brief that seems unrealistic for the stated phase and propose a leaner alternative rather than silently descoping.
