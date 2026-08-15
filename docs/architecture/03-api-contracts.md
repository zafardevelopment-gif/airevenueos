# AI Revenue OS — API & Webhook Contracts

**Phase 0 deliverable.**

---

## 1. Three distinct API surfaces

Conflating these is a common and expensive mistake. They have different auth, different stability guarantees, and different threat models.

| Surface | Consumer | Auth | Stability |
|---|---|---|---|
| **Internal** | First-party Next.js app | Supabase session (RLS) | Free to change |
| **Public** | Tenant integrators | `Bearer arvo_sk_…` API key | Versioned, breaking changes need notice |
| **Inbound webhooks** | Providers (Meta, Exotel, Razorpay) | Provider signature verification | Dictated by provider |

The first-party app does **not** consume the public API. It uses Server Actions and RLS-scoped queries directly. This avoids duplicating authorization in two places.

---

## 2. Internal surface — Server Actions

Not REST. Typed functions, validated with Zod, executing under the caller's RLS context.

```typescript
'use server';

const CreateEmployee = z.object({
  name: z.string().min(1).max(80),
  languages: z.array(z.string()).min(1),
  channels: z.array(z.enum(['voice','whatsapp','email'])).min(1),
  productIds: z.array(z.string().uuid()),
  personality: z.object({
    tone: z.enum(['professional','friendly','consultative','direct']),
    pace: z.enum(['slow','normal','brisk']),
  }),
});

export async function createEmployee(
  input: z.infer<typeof CreateEmployee>
): Promise<Result<{ id: string }, AppError>> { … }
```

Every action returns a `Result<T, AppError>` — errors are values, not exceptions, so the UI handles them exhaustively and no stack trace ever reaches a client.

```typescript
type AppError = {
  code: 'VALIDATION' | 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT'
      | 'CHANNEL_NOT_LIVE' | 'CONSENT_MISSING' | 'DND_BLOCKED'
      | 'USAGE_CAP_EXCEEDED' | 'PROVIDER_ERROR' | 'RATE_LIMITED';
  message: string;        // safe for display, never internal detail
  field?: string;
  retryable: boolean;
};
```

---

## 3. Public REST API — `/api/v1`

Auth: `Authorization: Bearer arvo_sk_live_…`. Key resolves to `tenant_id` + scopes; every query is tenant-scoped server-side. Rate limit: 100 req/min default, per key, `429` with `Retry-After`.

### Conventions
- `snake_case` JSON, ISO-8601 UTC timestamps, `uuid` ids
- Cursor pagination: `?limit=50&cursor=…` → `{ data: [], next_cursor: string|null }`
- `Idempotency-Key` header **required** on all POSTs that spend money or send messages; replays within 24h return the original response

### Endpoints

```
Leads
  GET    /v1/leads                    ?status&temperature&min_intent&q&cursor
  POST   /v1/leads                    (idempotent)
  GET    /v1/leads/{id}
  PATCH  /v1/leads/{id}
  DELETE /v1/leads/{id}               soft delete
  POST   /v1/leads/bulk               ≤1000; requires consent_basis + consent_source
  GET    /v1/leads/{id}/timeline      unified cross-channel
  GET    /v1/leads/{id}/memory

Conversations
  GET    /v1/conversations            ?lead_id&channel&status&from&to
  GET    /v1/conversations/{id}
  GET    /v1/conversations/{id}/turns
  POST   /v1/conversations/{id}/escalate   { reason }

Messaging  (all pass the outbound compliance guard)
  POST   /v1/messages/whatsapp        { lead_id, template_name?, variables?, body? }
  POST   /v1/messages/email           { lead_id, subject, body_html }
  POST   /v1/calls                    { lead_id, employee_id, campaign_id? }

Products / Knowledge
  GET|POST      /v1/products
  GET|PATCH|DEL /v1/products/{id}
  POST   /v1/knowledge/documents      multipart upload
  GET    /v1/knowledge/documents/{id} includes status
  POST   /v1/knowledge/crawl          { root_url, max_pages, max_depth }
  POST   /v1/knowledge/search         { query, limit } → grounded chunks

Employees / Campaigns
  GET|POST      /v1/employees
  GET|PATCH     /v1/employees/{id}
  POST   /v1/employees/{id}/prompt-versions
  POST   /v1/employees/{id}/rollback  { version }
  GET|POST      /v1/campaigns
  POST   /v1/campaigns/{id}/start|pause|stop
  GET    /v1/campaigns/{id}/stats

Analytics / Usage
  GET    /v1/analytics/overview       ?from&to&granularity
  GET    /v1/analytics/campaigns|products|employees|sources
  GET    /v1/usage                    ?metric&from&to
```

### Error shape
```json
{ "error": { "code": "CONSENT_MISSING",
             "message": "This lead has not consented to WhatsApp messages.",
             "retryable": false } }
```
No internal identifiers, no stack traces, no provider error text passed through verbatim.

---

## 4. Compliance guard — the one chokepoint

Every outbound path — API, campaign dialer, AI tool call, manual UI send — calls this. There is no other way to send.

```typescript
type GuardDecision =
  | { allow: true;  sandbox: boolean }
  | { allow: false; code: AppError['code']; message: string; retryAt?: Date };

async function guardOutbound(req: {
  tenantId: string; leadId: string; channel: ChannelKind;
  templateId?: string; estimatedCost?: UsageEstimate;
}): Promise<GuardDecision>;
```

Order of checks — **fail closed at every step**:

1. Channel state → `sandbox` means simulate, don't send; `pending_approval`/`rejected`/`suspended` → block
2. Lead consent for channel → missing/expired → `CONSENT_MISSING`
3. Lead `is_dnd` (voice/SMS, India) → blocked unless documented consent record exists
4. DND cache stale (> TTL) → re-scrub before proceeding
5. Business/calling hours → outside → `retryAt` = next window open
6. WhatsApp session window → closed → approved template required, else block
7. Usage caps → hard limit hit → `USAGE_CAP_EXCEEDED`
8. Emit `usage_event` + audit row

Every blocked attempt is logged. "Why didn't my campaign call this lead?" must always have an answer visible in the UI.

---

## 5. Inbound webhooks

Signature verified **before** body parse. Raw body preserved for HMAC. All are idempotent on provider event id.

```
POST /webhooks/exotel/call-status     X-Exotel-Signature
POST /webhooks/exotel/voice-stream    (WS upgrade → media plane)
POST /webhooks/whatsapp               X-Hub-Signature-256 (Meta)
GET  /webhooks/whatsapp               hub.challenge verification
POST /webhooks/email/events           SES SNS / provider signature
POST /webhooks/razorpay               X-Razorpay-Signature
POST /webhooks/stripe                 Stripe-Signature
POST /webhooks/calendar/google        channel token
```

Handlers are thin: verify → dedupe → enqueue → `200`. Never do work inline; providers retry aggressively on slow responses and that turns one event into a thundering herd.

---

## 6. Outbound webhooks (to tenants)

```
lead.created            lead.status_changed       lead.intent_changed
conversation.started    conversation.ended        conversation.escalated
call.completed          message.delivered         message.failed
meeting.booked          deal.won                  deal.lost
campaign.completed      usage.cap_warning         usage.cap_exceeded
compliance.channel_state_changed                  document.indexed
```

Envelope:
```json
{ "id": "evt_…", "type": "conversation.ended", "created_at": "…",
  "tenant_id": "…", "data": { … } }
```

Signed `X-ARVO-Signature: t=<ts>,v1=<hmac>`. Retries: 8 attempts, exponential backoff to 24h. 20 consecutive failures → endpoint auto-disabled + notification.

---

## 7. Media plane WebSocket protocol

Between telephony provider and media plane:

```
← { type: "start",  call_id, tenant_id, encoding: "mulaw", rate: 8000 }
← { type: "media",  payload: <base64 audio> }        continuous
→ { type: "media",  payload: <base64 audio> }        TTS output
→ { type: "clear" }                                   barge-in: flush buffer NOW
→ { type: "transfer", to: "+91…" }                    human takeover
← { type: "stop",   reason }
```

The `clear` frame is what makes barge-in perceptible to the customer — without it, already-buffered audio at the provider keeps playing for a second or more after the AI has "stopped," which feels broken.

---

## 8. Internal job queue

```typescript
type Job =
  | { kind: 'kb.extract';        documentId: string }
  | { kind: 'kb.embed';          documentId: string; chunkIds: string[] }
  | { kind: 'kb.crawl';          crawlJobId: string }
  | { kind: 'onboarding.generate'; tenantId: string }
  | { kind: 'campaign.tick';     campaignId: string }
  | { kind: 'campaign.dial';     campaignLeadId: string }
  | { kind: 'conversation.analyze'; conversationId: string }
  | { kind: 'usage.rollup';      day: string }
  | { kind: 'webhook.deliver';   endpointId: string; eventId: string }
  | { kind: 'compliance.dnd_scrub'; leadIds: string[] }
  | { kind: 'learning.analyze';  employeeId: string; window: string };
```

Every job carries `tenant_id`. Retries with exponential backoff, DLQ after max attempts, DLQ depth alerts.
