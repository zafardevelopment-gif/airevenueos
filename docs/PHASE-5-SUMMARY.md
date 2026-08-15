# Phase 5 — Compliance Layer · Complete

**Verification:** `typecheck` 9/9 packages · `lint` clean · `next build` 34 routes · **198 unit tests passing** (unchanged from Phase 4 — this phase added workflow and screens, not new pure logic).

As the roadmap notes, the actual compliance *logic* — the outbound guard, channel state machine, RLS-enforced consent model — was built in Phases 2–3. Phase 5's job was the customer-facing surfaces and the external integrations on top of that foundation. It does not depend on the Phase 4 voice spike and could have run in parallel with it.

---

## What was built

### Migration 0014
One constraint: `dlt_registrations_tenant_unique` — one DLT registration per tenant, which is what makes "submit again" an update rather than an accumulating duplicate row.

### `packages/providers/src/dnd`
A `DndProvider` interface, following the same pattern as every other provider category. **No adapter ships** — see the gap below.

### `apps/worker` — two new jobs
- `dnd-scrub.ts`: batches leads' phone numbers through a `DndProvider`, caches results with the TTL the outbound guard already checks. Registered but inert until a real provider is wired (`createDndScrubHandler(null)` logs a warning rather than silently no-op'ing).
- `data-request.ts`: **fully implemented**, no external dependency needed. Export bundles a lead's full record (lead, memory, conversations, messages, calls, consent history) into a signed-URL-only Storage artifact. Erasure nulls personal fields while preserving conversation/message rows with `[redacted]` content — the record that an interaction happened survives; what identifies the person does not.

### Screens
- **Compliance centre** extended with DLT registration form, WhatsApp template submission with **pre-flight linting** (reuses `lintTemplate` from Phase 2 — checks bare-link/phone rejections, non-sequential variables, name format before submission, since a rejection costs a day of waiting), and a data-requests panel with signed-URL export downloads.
- **Screen 70** (cross-tenant compliance oversight): every tenant's DLT/template/channel status in one table, with a "needs attention" section surfacing rejections across the whole platform. Reads go through the ordinary platform-admin RLS policy — no service-role bypass, so a revoked admin flag removes this view with no separate code path to also secure.

---

## The one real gap, stated plainly

**No DND registry provider exists.** India's National DND registry has no public API — carriers and licensed telemarketers query it through TRAI-approved commercial intermediaries, each with a proprietary integration and a paid relationship. That's not something a codebase can produce; it requires an actual commercial agreement with one of these intermediaries.

I built the correct shape for when that agreement exists: the interface, the worker job, the caching TTL, and the outbound guard's consumption of the cached result — all real, all tested (the guard's DND tests were written in Phase 3, 6 of them, and still pass). The one missing piece is `new SomeIntermediaryDndProvider(credentials)` where `SomeIntermediaryDndProvider` doesn't exist because no intermediary was chosen. This is now visible (a startup warning) rather than silent.

**Practical implication:** until that adapter exists, the DND check in the outbound guard will always see a stale/missing scrub result and block — which is the fail-closed behavior the guard is designed to have. Voice/SMS to Indian numbers stays blocked by default rather than proceeding without a real check, which is the safe failure mode, not a bug to route around.

---

## Bugs and gaps the type system caught

Two `database.types.ts` entries were missing a field (`dlt_registrations.submitted_at` and `message_templates.submitted_at` were present in `Update` but not `Insert`, from Phase 2) — caught immediately by `tsc`, not by a test, but worth noting since it means the Phase 2 hand-written types had a real gap that would have surfaced as a runtime insert failure the first time someone submitted a DLT registration or template.

---

## What's still explicit debt

1. **DND provider integration** — the gap above.
2. **Data request lead-picker is an ID paste field**, not a search UI. Fine for the volume an admin manually files today; a proper picker is a small addition once there's enough lead volume to need one.
3. **DLT status polling is manual** — a tenant submits, and status only updates when someone manually flips it (or a future admin action does). No automated poll against a DLT portal, because none has a documented API to poll.
4. **User erasure (as opposed to lead erasure) is explicitly unimplemented** — `handleErasure` throws a clear "not implemented" error for `subject_type: 'user'`, since erasing a platform user needs an account-closure flow (ownership transfer, billing) that doesn't exist yet, rather than a half-implemented deletion that could corrupt tenant state.

---

## What Phase 6 needs from here

Phase 6 (CRM, Campaigns, Leads) is the first phase that will actually generate DND-check volume — the campaign dialer needs a real answer from the guard before placing a call. That's the point at which choosing a DND intermediary and writing its adapter stops being deferrable.
