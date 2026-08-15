# Phase 3 — First AI Employee (WhatsApp + Email) · Complete

**Verification:** `typecheck` 8/8 packages · `lint` clean · `next build` 31 routes · **143 unit tests passing**.

---

## What was built

### Migrations 0012–0013 (7 new tables)
`leads`, `lead_memory`, `conversations`, `conversation_turns`, `calls`, `messages`, plus RLS for all of them. `conversations` and `conversation_turns` are **read-only to clients** — written only by the conversation engine via service role, so a client can never fabricate a completed call or edit what a customer actually said.

### `packages/core` — the pieces that make the AI trustworthy

| Module | Tests | What it does |
|---|---:|---|
| `conversation/engine` | — | Channel-agnostic turn processing: retrieve → assess grounding → generate → verify claims |
| `conversation/memory` | 10 | Extraction + merge — "never re-ask a known answer" |
| `conversation/tools` | 14 | Tool definitions, escalation triggers, argument validation |
| `intelligence/intent-scoring` | 13 | Rule-based scoring with decay, not a per-turn LLM call |
| `intelligence/sentiment` | 8 | Tone classification feeding response guidance |
| `intelligence/objections` | 13 | Detection + lookup of the **tenant's own** written response |

**143 tests total, up from 84 at the end of Phase 2.**

### `packages/providers` — WhatsApp + email
`MetaWhatsAppProvider` (Cloud API, HMAC-verified webhooks, template submission) and `ResendEmailProvider` (DNS-based SPF/DKIM/DMARC verification, Svix-verified webhooks). Both sit behind narrow interfaces — swapping either touches one adapter file.

**Per your request:** the LLM adapter now supports routing through OpenRouter instead of OpenAI directly — same `OpenAiLlmProvider` class, a `baseURL` override, because OpenRouter's API is OpenAI-compatible. Set `OPENROUTER_API_KEY` instead of `OPENAI_API_KEY` and the resolver picks it.

### `apps/worker` — the connections
`process-message.ts` is where every module above actually meets: retrieval feeds the engine, the engine's output feeds intent scoring and memory, and **every reply passes through the same `guardOutbound()` chokepoint** before anything is sent — a model deciding to "just send a WhatsApp message" does not bypass consent, DND, hours, or the session window.

### Screens (7 new)
Employee detail + script editor with version history/rollback · new-employee flow (auto-generates a first script from tenant knowledge) · lead list (sorted by intent) · lead detail unified timeline · new-lead form (consent required, not optional) · unified inbox.

---

## The one real gap this phase leaves open

**Real estate move.** I found the `@arvo/db` package's own `no-restricted-syntax` lint rule blocking my first draft of the webhook routes — I had constructed a second, unauthorized service-role client directly in `apps/web` to handle inbound webhooks. That rule exists for exactly this reason: **webhooks are the one place a request arrives before any tenant is known**, so they can't use `TenantScopedClient`.

Rather than suppress the rule, I added `packages/db/src/webhook-client.ts` — a narrow, explicitly-scoped surface that is now the *only other* sanctioned place a service-role client is constructed, alongside `packages/db/src/internal/`. Every method takes an explicit tenant id or scopes by a globally-unique provider reference. This is now the pattern for any future inbound-webhook work (voice callbacks in Phase 4, payment webhooks in Phase 8).

---

## Bugs the tests actually caught

1. **Objection detection's "someone" phrasing didn't match.** `"connect me with an agent"` has a subject between the verb and preposition that `"speak to a person"` doesn't — the regex needed an optional one-word gap.
2. **Timeline signal missed "by next week."** The pattern covered `this week`/`urgently` but not `by + relative time`, which is one of the more common ways someone actually states urgency.
3. **`clientEnv` parsed eagerly at module load** (carried over from Phase 2, hit again here) — fixed with a lazy Proxy so importing a constant doesn't trigger full env validation in tests.

None of these would have surfaced as a runtime error — they'd have quietly under-scored real leads or missed real objections, and gotten blamed on "the AI being inconsistent."

---

## Shortcuts and honest gaps

1. **Tool execution is validated but not wired to real actions.** `book_meeting`, `generate_payment_link`, etc. pass argument validation in `process-message.ts` and are logged as "ready for execution," but nothing calls a calendar API or payment provider yet. That's Phase 6 (campaigns/CRM) and Phase 8 (billing) territory.

2. **Vault integration is a placeholder.** `resolveWhatsAppSecret()` reads `WHATSAPP_ACCESS_TOKEN` from `process.env` rather than Doppler/Infisical. Fine for one tenant in development; wrong for production with per-tenant credentials, per the architecture doc's "never a raw credential in a database column" rule — the column already stores an opaque `secret_ref`, only the resolution is stubbed.

3. **No inbound lead creation from an unknown number.** A WhatsApp message from a phone with no matching lead is logged and dropped, not turned into a new lead. Reasonable for MVP — inbound-lead-from-cold-contact is a growth-marketing flow, not core to validating the conversation engine — but worth stating rather than silently omitting.

4. **DLT/calling-hours checks in the guard use placeholder tenant defaults** (`callingHours: null`) in `process-message.ts`'s `sendReply` — the actual settings UI for calling hours is a Phase 4 (voice) concern.

5. **Campaign id, deal pipeline, and full CRM are absent by design** — `conversations.campaign_id` has no FK yet, per the roadmap's Phase 6 placement.

---

## What Phase 4 (Voice) needs from here

The conversation engine, grounding, and guard are channel-agnostic and already proven over WhatsApp — Phase 4's job is wrapping the *same* `processTurn()` call in the 1200ms budget: STT streaming in, TTS streaming out, barge-in via the media plane's `clear` frame, and the media/worker containers that don't exist yet. Nothing in `packages/core` should need to change; if it does, that's a signal the channel-agnostic boundary leaked somewhere.
