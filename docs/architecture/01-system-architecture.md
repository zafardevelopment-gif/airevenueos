# AI Revenue OS — System Architecture

**Phase 0 deliverable.** No application code. This document defines the system shape, the runtime topology, and the reasoning behind the major decisions.

---

## 1. The single most important architectural fact

Everything in this product is shaped by one constraint: **a voice call is a soft-realtime system with a ~1200ms end-to-end budget, and Supabase Edge Functions cannot hold a bidirectional media socket for the duration of a call.**

Almost every other design decision follows from this. The brief lists Supabase as "the backend," which is correct for data, auth, and CRUD, but a media pipeline (telephony audio ⇄ STT ⇄ LLM ⇄ TTS) needs a long-lived stateful process. So the system is **two backends, one database**:

| Plane | Runtime | Responsibility |
|---|---|---|
| **Control plane** | Supabase (Postgres + Auth + Edge Functions + Realtime + Storage) | Tenants, users, RLS, CRUD, dashboards, webhooks, short jobs |
| **Media plane** | Long-running Node service on a container platform (Fly.io / Railway / GKE) | Voice call sessions, WebSocket audio, barge-in, latency budget |
| **Worker plane** | Same container platform, queue consumers | Ingestion, embeddings, crawling, campaign dialing, analytics rollups |

All three read/write the same Postgres. The media and worker planes connect as a **service role** and are therefore *outside* RLS — this is the highest-risk part of the design and is addressed explicitly in §6.

---

## 2. Runtime topology

```
                            ┌──────────────────────────────┐
                            │  Next.js (Vercel)            │
                            │  Tenant app · Super Admin    │
                            │  RSC + Server Actions        │
                            └──────┬─────────────┬─────────┘
                                   │ supabase-js │ REST/RPC
                          (anon key, RLS applies)│
                                   ▼             ▼
    ┌──────────────────────────────────────────────────────────────┐
    │                    SUPABASE (control plane)                  │
    │  Postgres 15 + pgvector + RLS   Auth   Storage   Realtime     │
    │  Edge Functions: webhooks, short sync tasks                   │
    └───────┬────────────────────────────────────┬─────────────────┘
            │ LISTEN/NOTIFY + pgmq                │ service role
            ▼                                     ▼
    ┌───────────────────┐              ┌──────────────────────────┐
    │  WORKER PLANE     │              │  MEDIA PLANE             │
    │  (containers)     │              │  (containers, sticky)    │
    │  · doc ingestion  │              │  · call session actor    │
    │  · web crawler    │              │  · WS: telephony audio   │
    │  · embeddings     │              │  · STT stream (Deepgram) │
    │  · campaign dialer│              │  · LLM stream (OpenAI)   │
    │  · analytics roll │              │  · TTS stream (Sarvam)   │
    │  · learning loop  │              │  · barge-in / VAD        │
    └─────────┬─────────┘              └───────────┬──────────────┘
              │                                    │
              ▼                                    ▼
        ┌─────────────────────────────────────────────────┐
        │         PROVIDER ABSTRACTION LAYER              │
        │  LLM │ STT │ TTS │ Telephony │ WhatsApp │ Pay    │
        └─────────────────────────────────────────────────┘
              │        │        │         │         │
           OpenAI  Deepgram  Sarvam    Exotel   Razorpay
                            ElevenLabs  Twilio*   Stripe
                                                (*Phase 4+)
```

---

## 3. Why these choices

### 3.1 Next.js App Router, server-first
Data fetching happens in React Server Components using the user's Supabase session, so **RLS is the enforcement layer for the entire tenant app**. There is no hand-written `WHERE tenant_id = ?` in page code that a developer can forget. Mutations go through Server Actions that call Postgres RPCs.

We deliberately do **not** build a separate REST API for the first-party frontend — it would duplicate authorization logic. The public REST API (§12 of brief) is a distinct, separately-authorized surface for third-party integrators.

### 3.2 The media plane is an actor-per-call
Each live call is one stateful object owning: the telephony WebSocket, a Deepgram streaming connection, a turn-taking state machine, the conversation buffer, and a TTS stream it can *cancel mid-sentence* (this is what makes barge-in work). Cancellation is the whole ballgame — barge-in isn't a feature you add later, it's a property of how you structure the audio pipeline from day one.

Sessions are sticky per call and hold no cross-call state, so the tier scales horizontally. A call is lost if its node dies; we accept this for MVP rather than building session handoff.

### 3.3 pgmq over an external broker
Job queueing uses `pgmq` (Postgres-native queue) rather than Redis/SQS. One less system to operate, transactional enqueue with the business write, and volumes at MVP scale (thousands of jobs/day) are nowhere near Postgres limits. Revisit if we exceed ~50 jobs/sec sustained.

### 3.4 pgvector, not a dedicated vector DB
Tenant knowledge bases are small — hundreds to low thousands of chunks each. `pgvector` with an HNSW index keeps embeddings in the same database as the RLS policies that protect them, which means **retrieval is tenant-isolated by the same mechanism as everything else.** A separate vector store would require reimplementing tenant isolation in a second place. That is a security argument, not a convenience one.

---

## 4. The conversation engine (channel-agnostic core)

The single most valuable architectural decision in this product: **the conversation engine does not know what channel it is on.**

```
    Channel Adapter                Conversation Core              Channel Adapter
   (inbound normalize)                                            (outbound render)
   ┌──────────────┐          ┌───────────────────────────┐        ┌──────────────┐
   │ Voice: STT   │          │  1. Load lead memory      │        │ Voice: TTS   │
   │ WhatsApp: msg│─ Turn ──▶│  2. Retrieve (RAG)        │─Reply─▶│ WhatsApp: txt│
   │ Email: body  │          │  3. Compose grounded ctx  │        │ Email: html  │
   └──────────────┘          │  4. LLM + tool calls      │        └──────────────┘
                             │  5. Guard: grounding chk  │
                             │  6. Extract: intent,      │
                             │     sentiment, memory     │
                             │  7. Persist turn          │
                             └───────────────────────────┘
```

A `Turn` is `{ conversation_id, role, text, metadata }`. The core returns a `Reply` plus extracted signals. Voice adapters add latency pressure and interruption; they do not add conversational logic.

**This is why Phase 3 (WhatsApp) before Phase 4 (voice) is the right sequencing** — it validates steps 1–7 with a text channel where a 3-second pause costs nothing, before we wrap them in a 1200ms realtime budget.

### 4.1 Tool calls available to the AI
`send_whatsapp_template`, `send_email`, `book_meeting`, `generate_payment_link`, `escalate_to_human`, `schedule_followup`, `update_lead_field`. Every tool is **compliance-gated at execution time, not at prompt time** — the model may decide to send a WhatsApp message, and the tool executor refuses if the 24-hour session window has closed or no approved template matches.

### 4.2 Grounding enforcement
Retrieval returns chunks with similarity scores. If the top score is below threshold, the system prompt switches to a constrained mode instructing the AI to acknowledge it doesn't have the answer and offer follow-up. Post-generation, factual claims (prices, features, dates) are checked against retrieved context; unsupported claims trigger a regeneration or escalation. Grounding failures are logged as a first-class metric per AI employee — this is the number that tells you whether the product is trustworthy.

---

## 5. Voice pipeline & latency budget

Target: **≤1200ms** from customer stops speaking → AI audio starts playing.

| Stage | Budget | Technique |
|---|---:|---|
| VAD endpointing | 250ms | Deepgram interim results + silence detection |
| STT finalize | 100ms | Streaming, already in flight |
| Retrieval | 120ms | HNSW, pre-warmed tenant cache |
| LLM first token | 500ms | Streaming, small context, prompt caching |
| TTS first audio | 200ms | Stream TTS from first *sentence*, not full response |
| Network/jitter | 100ms | Region-local media nodes |

Two techniques do most of the work: **stream the LLM into TTS at sentence boundaries** rather than waiting for the full completion, and **speculatively begin retrieval** on interim transcripts. Every stage is timed per turn and stored; p50/p95/p99 are dashboarded per tenant.

**Barge-in:** VAD detects customer speech while TTS is playing → immediately cancel the TTS stream, stop sending audio frames, discard the partial reply, mark the turn interrupted, and start listening. The interrupted-but-spoken portion is recorded in the transcript as what the customer *actually heard* — important, because the AI's memory of the conversation must match reality.

**Voicemail detection:** classifier on first 3s of audio (greeting length, absence of turn-taking, beep detection) → if voicemail, play a short pre-approved message and hang up rather than pitching to a machine.

---

## 6. Tenant isolation — the actual threat model

RLS on every table is necessary but **not sufficient**, because the worker and media planes connect with a service-role key that bypasses RLS. That is where cross-tenant leakage would actually happen.

Four layers:

1. **RLS on every table**, keyed by `tenant_id`, derived from JWT claims. Covers 100% of user-facing traffic.
2. **Service-role code never queries by user input.** Backend planes fetch a job, read its `tenant_id`, and pass it explicitly to every subsequent query through a `TenantScopedClient` wrapper that injects `tenant_id` and throws if omitted. Raw service-role clients are lint-banned outside the wrapper.
3. **Automated isolation tests** — a test suite that, for every table, creates two tenants and asserts tenant A cannot read/write/update/delete tenant B's rows via anon key, authenticated key, and RPC. This runs in CI and blocks merge. New table without a matching isolation test = failing build.
4. **Retrieval isolation** — vector search is always `WHERE tenant_id = $1` *before* the ANN operator, verified by a dedicated test that plants a poison document in tenant B and asserts it never surfaces for tenant A.

**Impersonation** issues a short-lived (15 min) token with `act_as_tenant` and `impersonator_user_id` claims, requires a typed reason, writes an audit row before the token is minted, and renders a persistent banner in the UI. Impersonation sessions are read-only by default; write access requires a second explicit toggle that is separately audited.

---

## 7. Provider abstraction layer

Each provider category sits behind a narrow interface. Resolution order: **tenant override → plan default → platform default**, read from `provider_configs` and cached.

```typescript
interface LlmProvider {
  complete(req: LlmRequest): Promise<LlmResponse>;
  stream(req: LlmRequest): AsyncIterable<LlmChunk>;
  readonly capabilities: { toolCalls: boolean; maxContext: number };
}

interface TtsProvider {
  synthesize(req: TtsRequest): AsyncIterable<AudioChunk>;  // must be cancellable
  listVoices(lang: string): Promise<Voice[]>;
}

interface TelephonyProvider {
  placeCall(req: CallRequest): Promise<CallHandle>;
  onInboundCall(handler: InboundHandler): void;
  attachMediaStream(callId: string): Promise<MediaSocket>;
}
```

Two rules make this real rather than decorative:
- **No provider SDK type crosses an interface boundary.** Business logic never sees an OpenAI or Exotel type.
- **The interface is the intersection of capabilities, not the union.** Provider-specific features are exposed via an explicit `capabilities` object that callers must check — otherwise the "abstraction" silently breaks on swap.

Honest caveat: telephony is the leakiest of these. Exotel and Twilio differ in media protocol, DTMF handling, and call-state vocabulary. The abstraction will hold for placing/receiving/streaming; expect provider-specific code behind feature flags for edge cases.

---

## 8. Compliance as a runtime gate

From the setup guide: approvals are **asynchronous** (Meta 1–3 days, DLT 1–2 days, DNS up to 24h). The product must never block the customer on them. Therefore:

**Every channel has independent state:** `sandbox → pending_approval → live` (plus `rejected`, `suspended`).

A tenant can be live on Email while WhatsApp is pending and Voice is in sandbox. Sandbox is fully functional with simulated sends — the customer tests the AI immediately, on day one, while paperwork clears in the background. This is what makes the "30-minute setup" claim honest.

The gate is enforced in **one place**: an outbound guard every send path must pass through.

```
send(channel, lead, content)
  → channel is live for tenant?        else → sandbox-log, no real send
  → lead consent valid for channel?    else → block + audit
  → DND scrubbed (voice/SMS, India)?   else → block unless documented consent
  → inside permitted hours?            else → defer to next window
  → WhatsApp: 24h window open?         else → require approved template
  → usage cap not exceeded?            else → throttle + alert
  → emit outbound + usage event
```

This guard is not optional and not bypassable. Placing it at a single chokepoint is the only way to be confident it is actually applied everywhere.

---

## 9. Usage metering & runaway-cost prevention

Every billable action emits a `usage_event` (call seconds, LLM tokens in/out, TTS chars, STT seconds, WhatsApp sends, storage). Events are append-only, aggregated to `usage_daily` rollups.

Caps are checked **at the guard, before the spend**, not reconciled after. A runaway campaign hits its cap and stops. Soft cap (80%) notifies; hard cap throttles. This directly answers the brief's "a runaway campaign can't silently produce a huge bill."

---

## 10. Risk register

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | Voice latency exceeds budget → unnatural calls | **High** | Phase 4 spike before full build; sentence-level TTS streaming; regional nodes; kill-switch to text channels |
| R2 | Cross-tenant leak via service-role code | **Critical** | `TenantScopedClient` + CI isolation tests + lint ban on raw client |
| R3 | AI hallucinates price/claim → legal exposure | **High** | Retrieval grounding + confidence threshold + claim verification + per-employee grounding metric |
| R4 | DLT/Meta approval rejected repeatedly → customer never goes live | Medium | Sandbox-first; in-app rejection reasons; pre-submission template linting |
| R5 | Exotel abstraction leaks on second provider | Medium | Build interface against Exotel + Twilio docs simultaneously in Phase 0 |
| R6 | Scope: 75 screens is 12+ months at this fidelity | **High** | See §11 — MVP is 28 screens |
| R7 | Telephony/WhatsApp per-tenant credential sprawl | Medium | Vault-backed secret refs in DB, never raw keys |
| R8 | AI learning loop degrades prompts silently | Medium | Human approval required; versioned; one-click rollback; A/B before promote |

---

## 11. Scope reality check (brief §16 asks me to flag this)

**The brief as written is not an MVP — it is a 3-year platform roadmap.** Flagging rather than silently descoping, per instruction:

| Requirement | Assessment | Leaner alternative |
|---|---|---|
| 75 screens | 12–18 months at production fidelity | **28 screens for MVP** (Phases 1–4). Full inventory stays as roadmap. |
| Unlimited AI employees + A/B + versioning | A/B testing needs traffic volume no pilot tenant will have | Ship versioning + rollback in MVP. **Defer A/B to Phase 7** when there's data to compare. |
| Video/Outlook/Teams/Zoom calendar integrations | 4 OAuth integrations ≈ 3 weeks, low MVP value | **Google Calendar only** in MVP. |
| Facebook Leads + Google Ads ingestion | Each is an OAuth app + review process | **CSV/Excel/API only** in MVP. |
| Reseller/white-label | Recursive tenancy — significant model complexity | Design the schema to permit it (`parent_tenant_id` from day one), **build in Phase 8.** |
| SOC2/ISO27001 | Not achievable pre-revenue | Maintain readiness checklist; defer certification. |
| Mobile companion app | Separate platform | **Responsive web** covers it for MVP. |
| Voice cloning | Consent/legal surface >> value now | Roadmap only, as brief states. |
| "Under 30 minutes" setup | Honest *only* because of sandbox-first | Keep — but never claim live calling in 30 min; approvals are external. |

**Recommended MVP definition:** two pilot industries, WhatsApp + Email live, voice in sandbox→beta, 28 screens, single region (India), no reseller. That is roughly a 5–6 month build with a small team, and it is a product you can actually sell.

---

## 12. Deployment

- **Frontend:** Vercel (preview per PR)
- **Supabase:** hosted, `ap-south-1`; migrations via CLI in CI
- **Media/Worker planes:** Docker → Fly.io (MVP, low-latency India region) → K8s manifests kept ready for scale-out
- **Secrets:** Doppler/Infisical → injected at runtime; DB stores only opaque references
- **Observability:** Sentry (errors), OpenTelemetry traces spanning web→worker→provider, structured JSON logs with `tenant_id` + `trace_id` on every line
- **CI:** typecheck → lint → unit → **RLS isolation suite** → migration dry-run → deploy

---

## 13. Phase 0 exit criteria

- [x] Architecture defined (this document)
- [ ] Database schema + RLS design
- [ ] API & webhook contracts
- [ ] Monorepo folder structure
- [ ] Design system + screen wireframes
- [ ] Confirmed scope reduction with stakeholder

Documents 02–05 follow.
