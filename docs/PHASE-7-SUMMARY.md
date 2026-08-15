# Phase 7 — Analytics, Insights, CEO Dashboard

## What was built

**Schema (migration 0016)**
- `meetings` — booked demos/calls, independent of any calendar sync (`provider`/`external_event_id` nullable).
- `calendar_connections` — one row per tenant per provider (`google`/`outlook`), vault-reference `secret_ref`, no adapter populates it yet.
- `ai_insights` — learning-loop output. Content (kind/title/body/evidence/confidence) is immutable to clients once written; only `status`/`reviewed_by`/`reviewed_at` can change, enforced by a `protect_insight_content()` trigger in addition to the RLS policy.
- `prompt_ab_tests` + `prompt_ab_assignments` — simple two-variant A/B testing.
- `analytics_daily` — one row per tenant/day/dimension(`overall`|`employee`|`campaign`|`product`|`source`)/dimension_id, written only by the rollup worker job.

**Core logic (`packages/core/src/intelligence/insights.ts`, 20 tests)**
- `analyzeObjectionTrends`, `analyzeBestCallTimes`, `calculateGroundingRates`, `analyzeLostReasons`, `evaluateAbTest` — all rule-based aggregation over structured signals already captured per turn (no second LLM pass over transcripts).
- Every function produces a suggestion; none apply anything. Human approval is a database-enforced gate (`app.publish_prompt_version`), not just a UI convention.

**Worker jobs**
- `analytics-rollup.ts` + `analytics-scheduler.ts` — daily aggregation of the previous day's conversations/calls/messages/deals/meetings into `analytics_daily`, across all five dimensions including `product` (via deals) and `source` (via `leads.source`).
- `learning-loop.ts` + `learning-loop-scheduler.ts` — weekly per-tenant run of the insights engine over the last 30 days, writing `ai_insights` rows with `status = 'new'`. Skips tenants with fewer than 20 conversations in the window to avoid insights built on a handful of data points.

**Screens**
- Analytics overview (42) — also serves as the brief's "CEO Dashboard" (described as a single page with no distinct screen number), reading only `analytics_daily` plus a handful of live counts (active employees, hot leads, pending follow-ups, open pipeline value).
- Campaign/product/employee/lead-source performance breakdowns (43–46) — bar-list views of the last 30 days of rollup data.
- AI insights feed (47) — accept/dismiss review queue.
- A/B test setup & results (23) — create a test, view live conversion rates, stop a test to record a winner via the shared `evaluateAbTest` significance rule.
- Meetings / demo scheduling view (48) — lists AI-booked meetings, flags unsynced ones.
- Calendar integration settings (49) — connection state UI with the OAuth gap stated explicitly (see below).
- Added a `BarList` primitive to `@arvo/ui` (no chart library existed; this repo had none before this phase).
- Added `insights.review`, `ab_tests.manage`, `calendar.manage` capabilities to the role matrix (owner/admin get all three, manager gets the first two).

## Key decisions

- **CEO Dashboard folded into the analytics overview**, not a separate screen. The brief lists its metrics in prose (§ "CEO Dashboard: single page") but assigns no screen number, and its metric list is a superset of what the overview already needed. ROI and CAC are the two brief-listed metrics *not* shown — both need cost data that billing (Phase 8) hasn't landed yet, and showing a fabricated `₹0` would be worse than omitting them with an explanation.
- **A/B test significance is a simple two-proportion comparison with a minimum-sample floor and a 5-point "meaningful gap" threshold**, not a full statistical test (chi-square, etc.) — Phase 0 flagged pilot tenants won't have volume for rigorous significance testing, and an honest "inconclusive" beats a sophisticated test that always returns "not significant" at this scale.
- **`analytics_daily` stores grounded-turn counts, not a pre-computed rate** — so any screen summing across a date range computes a correct weighted rate instead of naively averaging daily rates of different volumes.
- **Learning loop is weekly, rollup is daily** — rollup numbers are useful the next morning; insights need enough new signal since the last run to be worth a human's review time.
- **No chart library was introduced.** Added a small `BarList` primitive (proportional-width divs, degrades to a plain list for screen readers) instead of pulling in recharts/visx for four breakdown screens that only ever show ranked comparisons.

## Honest gaps

- **Google/Outlook OAuth is not implemented.** `calendar_connections` exists, the settings screen (49) reads/displays it, but no OAuth flow, token exchange, or calendar-push adapter exists — this requires real provider credentials this environment doesn't have. The UI states this plainly rather than showing a "Connect" button that does nothing. This matches the precedent set for Exotel/Deepgram/Sarvam (Phase 4) and DND registries (Phase 5).
- **Meetings never sync to an external calendar as a result.** Every `meetings` row today has `provider = null`. The meetings list (screen 48) works fully today regardless — booking, listing, status — since it was deliberately designed not to depend on calendar sync.
- **ROI and CAC are omitted from the analytics overview**, pending Phase 8 billing/cost data.
- ~~**`prompt_ab_assignments` has no writer yet.**~~ **Closed in a post-Phase-10 pass.** `campaign-tick.ts`'s `dispatchOne` now checks for a running `prompt_ab_tests` row for the dispatching employee (campaign-specific test wins over a standing all-traffic test), assigns the new conversation to whichever variant has fewer assignments so far (`assignAbVariant`, `packages/core/src/campaigns/ab-assignment.ts`, 5 tests), writes the `prompt_ab_assignments` row, and sets `conversations.prompt_version_id` to that variant's version. `process-message.ts` now prefers `conversation.prompt_version_id` over the employee's live `active_prompt_version_id` for every turn, so an assignment holds for the conversation's whole lifetime even if the employee's active script changes mid-test. This only covers the outbound campaign-dispatch path, not inbound-initiated conversations (a lead messaging in first) — those still use the employee's active version, since there is no campaign context to look up a test from.

## What the next phase needs

- Phase 8 (per roadmap: migrations 0011–0012, Razorpay + Stripe billing) should wire ROI/CAC once cost data exists, and can reuse `analytics_daily`'s per-dimension revenue columns directly.
- Whoever revisits campaign/conversation dispatch should wire `prompt_ab_assignments` inserts into the conversation-start path (campaign-tick.ts and/or process-message.ts) so A/B tests actually populate data — this is the one functional gap above that isn't blocked on external credentials.
- Real calendar OAuth (Google first, per brief) would slot into `calendar_connections` and the existing settings screen without further schema changes.
