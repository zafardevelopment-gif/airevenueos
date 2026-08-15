# AI Revenue OS — Screen Inventory & Wireframes

**Phase 0 deliverable.** All 75 screens from brief §13.3 catalogued, with MVP scope marked and key screens wireframed.

---

## 1. MVP cut

**28 of 75 screens** ship in Phases 1–4. The rest are sequenced into later phases. Nothing is dropped — everything below has a phase.

| Phase | Screens | Count |
|---|---|---|
| 1 — Foundation | 3–7, 17, 54–56, 60–61 | 11 |
| 2 — Onboarding + KB | 8–16, 24–29 | 15 |
| 3 — WhatsApp/Email AI | 19–22, 33–34, 41 | 7 |
| 4 — Voice | 38–40 | 3 |
| **MVP subtotal** | *(overlaps resolved)* | **28** |
| 5 — Compliance | 53, 70 | 2 |
| 6 — CRM/Campaigns | 30–32, 35–37 | 6 |
| 7 — Analytics | 18, 23, 42–47, 48–49 | 10 |
| 8 — Billing/Reseller | 50–52, 59, 63, 69, 71–72 | 8 |
| 9 — Hardening | 57–58, 64–68 | 7 |
| 10+ — Expansion | 1–2, 62, 73–75 | 6 |

**Rationale for the MVP line:** ship the shortest path from *sign up* to *a real AI conversation the customer trusts*. That path needs auth, onboarding, knowledge, one employee, leads, and an inbox. It does not need analytics dashboards (no data yet), A/B testing (no volume yet), or a reseller portal (no resellers yet).

Marketing landing and pricing pages (1–2) are Phase 10 in this plan because pilot customers are sold directly, not self-serve. Build them when self-serve signup opens.

---

## 2. Full inventory

Legend: **M** = MVP · phase number = when built

### A. Public / Pre-login
| # | Screen | Phase |
|---|---|---|
| 1 | Marketing landing | 10 |
| 2 | Pricing | 10 |
| 3 | Login | **M**·1 |
| 4 | Sign up | **M**·1 |
| 5 | Forgot password | **M**·1 |
| 6 | Reset password | **M**·1 |
| 7 | Email verification | **M**·1 |

### B. Onboarding Wizard — all **M**·2
8 Company basics · 9 Languages & hours · 10 Products/crawl · 11 Communication setup · 12 AI voice & first employee · 13 Review generated assets · 14 Sandbox test · 15 Compliance checklist · 16 Go-live

> **Change from brief:** the setup guide adds **email sending domain (SPF/DKIM/DMARC)** as a distinct step. Inserting it as **step 11b** — it's the only channel that can go live same-day, so it belongs in onboarding, not settings.

### C. Home & Core
| # | Screen | Phase |
|---|---|---|
| 17 | Home dashboard (Shift Board + snapshot) | **M**·1 |
| 18 | Notifications center | 7 |

### D. AI Employees
| # | Screen | Phase |
|---|---|---|
| 19 | Employee roster (Shift Board) | **M**·3 |
| 20 | Employee detail — profile | **M**·3 |
| 21 | Employee performance | 7 |
| 22 | Script editor + version history | **M**·3 |
| 23 | A/B test setup & results | 7 |

### E. Knowledge Base — all **M**·2
24 Document library · 25 Document detail/versions · 26 Crawl manager · 27 FAQ manager

### F. Products — all **M**·2
28 Product list · 29 Product detail

### G. Campaigns
30 Campaign list · 31 Campaign builder · 32 Live monitor — all Phase 6

### H. Leads / CRM
| # | Screen | Phase |
|---|---|---|
| 33 | Lead list | **M**·3 |
| 34 | Lead detail — unified timeline | **M**·3 |
| 35 | Import wizard | 6 |
| 36 | Deals pipeline (Kanban) | 6 |
| 37 | Tasks & activities | 6 |

> Phase 3 needs leads to converse with; a **minimal single-lead create form** ships in Phase 3, full import wizard in Phase 6.

### I. Live Operations — all **M**·4
38 Live calling console · 39 Live transcript & sentiment · 40 Human takeover queue

### J. Conversations
41 Unified inbox — **M**·3

### K. Analytics — all Phase 7
42 Overview · 43 Campaign perf · 44 Product perf · 45 Employee perf · 46 Source perf · 47 AI insights feed

### L. Meetings — Phase 7
48 Calendar view · 49 Calendar integration settings

### M. Billing & Compliance
| # | Screen | Phase |
|---|---|---|
| 50 | Plan & invoices | 8 |
| 51 | Usage meters & caps | 8 |
| 52 | Payment methods | 8 |
| 53 | Compliance center | 5 |

### N. Team & Settings
| # | Screen | Phase |
|---|---|---|
| 54 | Team & roles | **M**·1 |
| 55 | Company profile | **M**·1 |
| 56 | Channels settings | **M**·1 |
| 57 | Notification preferences | 9 |
| 58 | API keys & webhooks | 9 |
| 59 | White-label branding | 8 |

### O. Super Admin
| # | Screen | Phase |
|---|---|---|
| 60 | Tenant list | **M**·1 |
| 61 | Tenant detail (impersonate/suspend) | **M**·1 |
| 62 | Onboarding on behalf of | 10 |
| 63 | Plans & pricing config | 8 |
| 64 | AI model & provider config | 9 |
| 65 | Default template library | 9 |
| 66 | Platform analytics | 9 |
| 67 | System health & logs | 9 |
| 68 | Announcements | 9 |
| 69 | Reseller management | 8 |
| 70 | Cross-tenant compliance | 5 |

### P. Reseller Portal — Phase 8
71 Sub-tenant list · 72 Billing/markup config

### Q. Mobile companion — Phase 10+
73 Hot leads · 74 Takeover approval · 75 Call log
*(Responsive web covers these for MVP.)*

---

## 3. Key wireframes

### Screen 17 — Home Dashboard

```
┌──────────────────────────────────────────────────────────────────────┐
│ ▸ 14:32 Emma booked a demo with Rohan Sharma · 14:31 Sara sent …     │
├──────────────────────────────────────────────────────────────────────┤
│  Good morning, Priya                              Today ▾            │
│                                                                      │
│  ┌────────────┬────────────┬────────────┬────────────┐              │
│  │ CALLS      │ CONNECTED  │ MEETINGS   │ PIPELINE   │  stat tiles  │
│  │ 247        │ 89         │ 12         │ ₹4.2L      │              │
│  │ ▲12% vs yd │ 36% rate   │ ▲3 vs yd   │ ▲₹40k      │              │
│  └────────────┴────────────┴────────────┴────────────┘              │
│                                                                      │
│  YOUR AI EMPLOYEES                              [ View all → ]      │
│  ┌──────────────┬──────────────┬──────────────┐                     │
│  │ ● EMMA       │ ● SARA       │ ○ VIKRAM     │  ← Shift Board      │
│  │   ON CALL    │   MESSAGING  │   IDLE       │                     │
│  │ Rohan Sharma │ 3 WhatsApp   │ Next: 15:00  │                     │
│  │ 02:47        │ in progress  │              │                     │
│  └──────────────┴──────────────┴──────────────┘                     │
│                                                                      │
│  ┌───────────────────────────┬────────────────────────────┐         │
│  │ NEEDS YOUR ATTENTION      │ HOT LEADS                  │         │
│  │ ⚠ 2 calls want a human    │ Rohan Sharma      94  🔥   │         │
│  │ ⚠ WhatsApp template       │ Meera Patel       88  🔥   │         │
│  │   rejected — fix wording  │ Arjun Nair        81  🔥   │         │
│  │ • 8 leads need follow-up  │                            │         │
│  └───────────────────────────┴────────────────────────────┘         │
└──────────────────────────────────────────────────────────────────────┘
```

Empty state (new tenant): the Shift Board region becomes a single call-to-action card — *"No AI employees yet — create your first one"* — rather than an empty grid.

### Screen 15 — Compliance Go-Live Checklist

The screen that makes sandbox-first legible. Each channel independent.

```
┌──────────────────────────────────────────────────────────────────────┐
│  Compliance checklist                                                │
│  Clear a channel's items to switch it from testing to live.          │
│  You can keep testing everything meanwhile — nothing is blocked.     │
│                                                                      │
│  EMAIL                                            [ ● LIVE ]         │
│  ✓ Sending domain verified   ✓ SPF   ✓ DKIM   ✓ DMARC               │
│  ─────────────────────────────────────────────────────────────       │
│  WHATSAPP                                  [ ◐ PENDING META ]        │
│  ✓ Number verified                                                   │
│  ✓ Business verification submitted    ⏱ 1–3 business days           │
│  ⚠ Template "welcome_v1" rejected                                    │
│      Reason: display name doesn't match registered business name     │
│      [ Fix and resubmit ]                                            │
│  ─────────────────────────────────────────────────────────────       │
│  VOICE                                     [ ◐ PENDING DLT ]         │
│  ✓ Calling number assigned    ✓ Calling hours 09:00–19:00           │
│  ⏱ DLT registration submitted — 1–2 business days                   │
│  ✓ Recording consent disclosure enabled                              │
│  ─────────────────────────────────────────────────────────────       │
│  CONSENT                                          [ ● READY ]        │
│  ✓ Import flow records consent source for every lead list            │
│                                                                      │
│  Email is ready to go live now.  [ Take Email live → ]              │
└──────────────────────────────────────────────────────────────────────┘
```

Note the tone: pending states explain *how long* and *what happens next*; rejections show the actual reason and a fix action. This is the screen customers will be most anxious on — it must reduce anxiety, not create it.

### Screen 38 — Live Calling Console

```
┌──────────────────────────────────────────────────────────────────────┐
│  Live calls                              3 active · 12 queued        │
│  ┌────────────────────┬────────────────────┬────────────────────┐   │
│  │ ● EMMA    02:47    │ ● SARA    00:34    │ ● EMMA-2  01:12    │   │
│  │ Rohan Sharma       │ Meera Patel        │ Arjun Nair         │   │
│  │ +91 98••• •••21    │ +91 99••• •••07    │ +91 97••• •••55    │   │
│  │ ▁▃▅▇▅▃▁ speaking   │ ▁▁▂▁▁ listening    │ ▁▃▅▃▁ speaking     │   │
│  │ 😊 interested      │ 😐 neutral         │ 😕 confused        │   │
│  │ Intent 82 ▲        │ Intent 45          │ Intent 38 ▼        │   │
│  │ [Listen] [Take over]│ [Listen] [Take over]│ [Listen] [Take over]│  │
│  └────────────────────┴────────────────────┴────────────────────┘   │
│                                                                      │
│  ⚠ NEEDS A HUMAN (2)                                                │
│  Priya Menon · intent 94 · asked for a manager   [ Take over now ]  │
│  Karan Shah · frustrated 2 turns                 [ Take over now ]  │
└──────────────────────────────────────────────────────────────────────┘
```

Latency indicator (p95 this minute) sits in the header — if the pipeline degrades, ops sees it before customers complain.

### Screen 34 — Lead Detail

```
┌───────────────────────────────────┬──────────────────────────────────┐
│  Rohan Sharma          [🔥 HOT]   │  AI MEMORY                       │
│  +91 98765 43210 · rohan@acme.in  │  Budget      ₹5–8L               │
│  Acme Realty · Mumbai             │  Decision    with co-founder     │
│  Intent 94 ─────────────────●──   │  Timeline    this quarter        │
│                                   │  Competitor  Housing.com         │
│  [Call] [WhatsApp] [Email] [Task] │  Pain        manual follow-ups   │
│  ─────────────────────────────────│  ────────────────────────────    │
│  TIMELINE          All ▾          │  CONSENT                         │
│  ┌──────────────────────────────┐ │  ✓ WhatsApp  webform 12 Jul      │
│  │ 📞 Today 14:22 · Emma · 4:12 │ │  ✓ Email     webform 12 Jul      │
│  │    Discussed 3BHK Powai.     │ │  ✓ Voice     not on DND          │
│  │    Objection: price.         │ │  ────────────────────────────    │
│  │    → Demo booked Thu 11:00   │ │  NEXT                            │
│  │    [ Transcript ] [ Audio ]  │ │  Demo · Thu 11:00                │
│  ├──────────────────────────────┤ │  Follow-up · Fri                 │
│  │ 💬 Yesterday · WhatsApp      │ │                                  │
│  │    Sent brochure. Read ✓✓    │ │                                  │
│  └──────────────────────────────┘ │                                  │
└───────────────────────────────────┴──────────────────────────────────┘
```

One timeline, all channels — the brief's "single unified customer timeline" is the whole point of this screen, so channel is a filter, never a separate tab.

### Screen 22 — Script Editor with Version History

```
┌──────────────────────────────────────────────────────────────────────┐
│  Emma · Sales script            v7 (live)          [Preview] [Save]  │
│  ┌────────────────────────────────────┬───────────────────────────┐ │
│  │ PERSONALITY                        │ VERSION HISTORY           │ │
│  │ Tone      [Consultative ▾]         │ ● v7  live · 12 Jul       │ │
│  │ Pace      [Normal ▾]               │   Priya · softened price  │ │
│  │                                    │   [ Compare ]             │ │
│  │ GREETING                           │ ○ v6  10 Jul              │ │
│  │ ┌────────────────────────────────┐ │   AI suggested            │ │
│  │ │ Hi, this is Emma from Acme     │ │   [ Compare ] [ Restore ] │ │
│  │ │ Realty. Is now an okay time?   │ │ ○ v5  8 Jul               │ │
│  │ └────────────────────────────────┘ │   Priya · added objection │ │
│  │                                    │   [ Compare ] [ Restore ] │ │
│  │ OBJECTION HANDLING                 │                           │ │
│  │ Too expensive       [ Edit ]       │ ─────────────────────     │ │
│  │ Need approval       [ Edit ]       │ 💡 AI SUGGESTION          │ │
│  │ Using a competitor  [ Edit ]       │ 12 calls lost on "price   │ │
│  │ [ + Add objection ]                │ too high". A softer       │ │
│  │                                    │ framing may help.         │ │
│  │ GUARDRAILS                         │ [ Review ] [ Dismiss ]    │ │
│  │ ☑ Only answer from knowledge base  │                           │ │
│  │ ☑ Escalate if intent > 90          │ Needs your approval       │ │
│  │ ☑ Never quote unlisted prices      │ before going live.        │ │
│  └────────────────────────────────────┴───────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────┘
```

The AI learning loop *suggests*; a human *approves*. The UI makes that boundary explicit — brief §7.15 requires it and it is the difference between a system that improves and one that drifts.

---

## 4. Cross-cutting screen requirements

Every screen must satisfy these before it's considered done:

1. **Loading** — skeleton matching final layout, not a spinner (prevents layout shift)
2. **Empty** — invitation to act, per tone guide
3. **Error** — what happened + how to fix + retry affordance
4. **Partial** — some data loaded, some failed; never a blank page for one failed widget
5. **Sandbox** — clearly marked when tenant/channel is in testing mode
6. **Responsive** — down to 360px
7. **Keyboard** — full operation, visible focus
8. **Permissions** — hide or disable-with-reason based on role; never a dead-end 403
