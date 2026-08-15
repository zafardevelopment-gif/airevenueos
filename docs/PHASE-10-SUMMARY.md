# Phase 10 — Multi-industry

This is the final phase of the 0–10 build. See the note at the bottom for what "complete" means and doesn't mean.

## What was built

**Marketing & pricing (screens 1-2)**
- `apps/web/src/app/(marketing)/` — a new public route group with its own header/footer shell (no NavRail/AdminNav, which both assume a signed-in session).
- The landing page now lives at `(marketing)/page.tsx` and owns the root route `/`; the old `apps/web/src/app/page.tsx` (an unconditional redirect to `/login`) was removed. A signed-in visitor still redirects to `/dashboard`; a logged-out one now sees a real landing page.
- `/pricing` reads the real `plans` catalog (migration 0017, built in Phase 8) — no separate marketing-content model, the same table the admin plans screen manages. "Start free trial" carries the chosen plan's slug to `/signup?plan=<slug>`.

**Plan selection at signup (previously entirely absent)**
- `app.provision_tenant` (migration 0019) gained an optional `p_plan_slug` parameter — when it names an active plan, a `trialing` subscription row is created in the same transaction as the tenant. An unknown/omitted slug is not an error; the tenant is still created, same as before this phase.
- Both provisioning call sites (`signUp`'s immediate path and the email-confirmation `auth/callback` route) now thread the plan slug from signup metadata through to the RPC.
- The old 6-argument RPC signature was dropped in the same migration (not just overloaded) so exactly one `provision_tenant` function exists — avoids any ambiguity between old and new call shapes.

**Screen 62 — onboarding-on-behalf-of-customer**
- New: `apps/web/src/app/(admin)/admin/tenants/new/` — a platform admin fills in a customer's company basics, industry, and (optionally) plan, and the customer receives a real invite email to set their own password.
- Built as a genuinely distinct flow from impersonation, which requires the tenant to already exist. `packages/db/src/admin-provisioning-client.ts` (a new, fourth sanctioned service-role surface, alongside `internal/`, `webhook-client.ts`, `notify.ts`) uses the Supabase Auth Admin API to invite a user who doesn't exist yet, then runs the same tenant/profile/audit-log inserts `provision_tenant` performs — necessarily duplicated in application code rather than calling the RPC, since that RPC is `security definer` keyed to the *caller's* `auth.uid()`, and there is no "run this RPC as a user who was just created" primitive.

**Industry template library — wired to a real consumer**
- `prompt_templates` (built in Phase 9, migration 0018) had zero consumers until this phase. `generateOnboardingAssets` (`packages/core/src/onboarding/generation.ts`) gained an optional `templateHint` field — an admin-curated industry template's `system_prompt`, if one exists, passed as **style and structure inspiration only**. The prompt explicitly instructs the model never to copy facts from it, since a template mentions no specific tenant's real products — only this tenant's own knowledge base excerpt is a source of truth. Wired at the one call site that generates a new employee's first script (`apps/web/src/app/(app)/employees/actions.ts`).

## Key decisions

- **"Multi-industry" required almost no code changes to unlock.** Research at the start of this phase found the onboarding generation pipeline was already fully industry-agnostic (no `if (industry === 'real_estate')` branching anywhere), `ALL_INDUSTRIES` already had all 12 industries validated in the signup zod schema, and `provision_tenant` never restricted the industry value at the database level. `PILOT_INDUSTRIES` was always a dropdown-ordering convenience, never an enforced gate. This phase's actual work was the marketing funnel (landing/pricing/plan-selection) and the two genuinely missing pieces (screen 62, template library consumption), not lifting a restriction that never existed in code.
- **Screen 62 duplicates `provision_tenant`'s logic in TypeScript rather than adding a new RPC variant.** A `security definer` Postgres function fundamentally can't "act as" a user session that doesn't exist yet — the invite has to happen first (Auth Admin API), and only after that does a user id exist to attach a tenant to. Given that, matching the RPC's slug-collision and platform-admin-bootstrap behavior in `AdminProvisioningClient` was more honest than trying to force a shared code path where none can exist.
- **The template hint is inspiration, never a source of claims.** Passing a template's text into the generation prompt without this constraint would risk the model treating template content ("we offer 24/7 support") as fact about a specific tenant that never said that — the explicit instruction preserves the grounding rule this codebase has enforced since Phase 3's `generateOnboardingAssets` was first built.

## Honest gaps

- **No plan-change/upgrade flow exists yet** — a tenant's plan is fixed at whichever one they picked (or didn't) at signup; changing plans still requires the checkout flow that Phase 8 left stubbed (`not_configured` — no live Razorpay/Stripe credentials). This was already a known Phase 8 gap, not new to this phase.
- **`prompt_templates` has exactly one consumer now (new-employee first-script generation), not every generation call site.** Onboarding's very first asset-generation pass (during the wizard itself, screen 13) does not yet read from the library — only the "add another employee later" path does. Extending it to the wizard is a small, self-contained follow-up.
- **No terms-of-service or privacy-policy page exists** — the signup form links to "our terms and privacy policy" with no actual page behind either link. This is a legal/content gap, not a technical one, and was out of scope for what this phase could reasonably author.
- **Screen 62's admin-created tenant has no plan-selection UI beyond a flat list of active plans** — no markup/discount logic for a directly-sold customer (that's the reseller markup mechanism from Phase 8, which applies to `parent_tenant_id` relationships, a different scenario from a platform-admin-onboarded direct customer).

## What this closes out

This is the last of the ten planned phases (0 through 10). Every phase's own summary documents its honest gaps — collectively: live payment checkout (Razorpay/Stripe), Google Calendar OAuth, real observability/APM, outbound webhook delivery, and a live pen-test/load-test/multi-region deployment all remain flagged as needing real external credentials or infrastructure this environment doesn't have. Everything else — the full RLS-isolated multi-tenant data model, the channel-agnostic conversation engine, campaign/CRM/analytics/insights/billing schema and UI, the vault, and now the public-facing funnel — is real, tested, and wired end-to-end.
