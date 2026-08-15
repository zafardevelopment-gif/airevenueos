# Phase 6 — CRM, Campaigns, Leads · Complete

**Verification:** `typecheck` 9/9 packages · `lint` clean · `next build` 40 routes · **239 unit tests passing** (up from 198).

---

## What was built

### Migration 0015 (5 new tables)
`campaigns`, `campaign_leads`, `deals`, `tasks`, `notifications` — all RLS-enforced. Two triggers worth noting: `stamp_deal_outcome` sets `won_at`/`lost_at` automatically on stage transition (never independently editable, so a report built on those timestamps can't be corrupted by a backdated edit), and the deferred `conversations.campaign_id` FK from migration 0012 is finally wired now that campaigns exist.

### `packages/core/src/campaigns` — 41 new tests
| Module | Tests | What it does |
|---|---:|---|
| `scheduling` | 23 | Timezone-aware schedule windows, exponential retry backoff, lead-filter matching, daily capacity |
| `dedupe` | 18 | Phone-priority dedupe key computation, batch grouping for the import wizard, most-complete-field merging |

### `apps/worker` — two new jobs
- `campaign-tick.ts`: dispatches a batch of due leads per tick rather than looping an entire campaign in one job run — a 10,000-lead campaign must not hold a worker slot indefinitely.
- `campaign-scheduler.ts`: the thing that actually produces `campaign_tick` jobs, on a 60-second poll of `status = 'running'` campaigns.

Critically, a campaign-originated conversation calls the **exact same `process_message` pipeline** every other channel uses — there is no separate "campaign send" code path that could drift from the outbound guard.

### Screens (9 new)
Campaign list/builder/live monitor · lead import wizard (client-side CSV parsing, column mapping, duplicate review before anything is written) · deals kanban · tasks · notifications center + header bell.

---

## Two design decisions worth explaining

**The kanban board has no drag-and-drop.** Each card exposes a "move to stage" `<select>` instead. This isn't a corner cut — a select is fully keyboard-operable and works identically for a screen reader user, while drag-only interaction fails both. The design system's accessibility commitments (Phase 0) rule out drag-only as the *sole* mechanism; a visual drag layer could be added on top later as an enhancement, but the select is a complete, accessible interaction on its own.

**Campaign lead-filter snapshotting.** Starting a campaign evaluates the filter once and writes `campaign_leads` rows — it does not re-evaluate the filter live on every tick. A lead that stops matching mid-campaign (say, its status changes) stays in the working set rather than being dropped, because a human started that outreach relationship and abandoning it silently mid-way would be worse than finishing a slightly-stale batch.

---

## The notifications escalation gap

Escalation notifications (wired into `process_message.ts`) currently notify **every** owner/admin/manager/agent on the tenant, not one assigned person — there's no assignment concept for an escalated call yet. This is stated as a deliberate MVP simplification, not an oversight: building real assignment (who's on shift, round-robin, load balancing) is its own feature that belongs in a later phase once there's usage data showing it's needed. For now, everyone who could plausibly answer sees it.

---

## Bugs the type system caught

`exactOptionalPropertyTypes` rejected two spots in `dedupe.ts` where an object literal explicitly set a key to `string | undefined` — the fix (conditionally spreading the key in rather than assigning `undefined` to it) is the same pattern established in earlier phases, but it's worth noting the compiler keeps finding real instances of it rather than this becoming a solved problem once and for all.

---

## Honest gaps

1. **No campaign retry-on-failure test coverage against real send failures.** `decideRetry`'s logic is fully tested (23 tests), but `campaign-tick.ts`'s actual failure path (a `process_message` job that throws) has not been exercised against a real failure, since Phase 4's voice spike and Phase 5's DND provider are both still outstanding — a campaign dialing voice leads would currently be blocked at the DND check by design (fail-closed), which is correct but means voice campaigns can't be end-to-end tested yet either.
2. **Deal probability is not auto-calculated** from intent score or stage — it's a manual field on the deal, unlike `leads.intent_score` which the scoring engine owns exclusively.
3. **No campaign A/B testing** — explicitly deferred to Phase 7 per the Phase 0 roadmap (needs volume this MVP won't have yet).
4. **The import wizard's duplicate-merge is automatic**, not reviewable row-by-row before commit — the wizard shows counts and which rows were merged, but doesn't let a user override a specific merge decision. Reasonable for MVP; a full review UI is more wizard than the current volume justifies.

---

## What Phase 7 needs from here

Phase 7 (Analytics & Insights) is the first consumer of the `usage_events`/`campaign_leads`/`deals` data this phase generates — the rollup pipeline has real data to aggregate for the first time. The AI learning loop also depends on there being enough conversation volume (campaigns + WhatsApp + email, all now wired) to have something to learn from.
