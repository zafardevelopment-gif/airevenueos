import { serviceClient } from './internal/service-client';

/**
 * The one sanctioned surface for a platform admin provisioning a tenant on a
 * customer's behalf (screen 62, "Onboarding-on-behalf-of-customer flow").
 *
 * Distinct from `app.provision_tenant` (the self-serve RPC every tenant's own
 * signup calls): that RPC is `security definer` keyed to `auth.uid()` of the
 * CALLER, so it can only ever provision a workspace for whoever is currently
 * signed in. An admin filling in company basics for a customer over the
 * phone is provisioning for a user who doesn't exist yet — there is no
 * `auth.uid()` to key off. This client uses the Auth Admin API (service
 * role) to create that user first, then runs the same tenant/profile/audit
 * inserts `provision_tenant` performs, directly, since there is no
 * "run this RPC as a different user" primitive in Postgres/Supabase.
 *
 * Alongside `webhook-client.ts` and `vault-client.ts`, this is one of the
 * few sanctioned service-role surfaces outside `internal/` — see that file's
 * docstring, which explicitly calls out "tenant provisioning" as a
 * legitimate direct use.
 */
export const AdminProvisioningClient = {
  /**
   * Invites a new user by email (Supabase sends the invite/set-password
   * link) and provisions a tenant + owner profile for them in one call.
   *
   * Mirrors `app.provision_tenant`'s slug-collision and platform-admin
   * bootstrap logic in application code rather than calling the RPC, since
   * the RPC has no path for "act as a user who was just created" — Postgres
   * RPCs run as the invoking role, and there is no user session to invoke it
   * with, only a freshly-minted auth user id.
   */
  async provisionOnBehalfOf(input: {
    email: string;
    fullName: string;
    companyName: string;
    industry: string;
    country: string;
    currency: string;
    timezone: string;
    planSlug: string | null;
    createdByAdminId: string;
  }): Promise<{ tenantId: string; userId: string }> {
    const db = serviceClient();

    const { data: invited, error: inviteError } = await db.auth.admin.inviteUserByEmail(input.email, {
      data: { full_name: input.fullName },
    });

    if (inviteError || !invited.user) {
      throw new Error(inviteError?.message ?? 'Could not invite that user.');
    }

    const userId = invited.user.id;

    const slug = await uniqueSlug(input.companyName);

    const { data: tenant, error: tenantError } = await db
      .from('tenants')
      .insert({
        name: input.companyName.trim(),
        slug,
        industry: input.industry,
        country: input.country,
        currency: input.currency,
        timezone: input.timezone,
        status: 'trial',
      })
      .select('id')
      .single();

    if (tenantError || !tenant) {
      throw new Error(tenantError?.message ?? 'Could not create the workspace.');
    }

    const { error: profileError } = await db.from('user_profiles').insert({
      id: userId,
      tenant_id: tenant.id,
      email: input.email,
      full_name: input.fullName,
      role: 'owner',
      is_platform_admin: false,
    });

    if (profileError) {
      throw new Error(profileError.message);
    }

    await db.from('audit_logs').insert({
      tenant_id: tenant.id,
      actor_user_id: input.createdByAdminId,
      action: 'tenant.created_on_behalf_of',
      resource_type: 'tenant',
      resource_id: tenant.id,
      reason: `Provisioned on behalf of ${input.email} by platform admin`,
    });

    if (input.planSlug) {
      const { data: plan } = await db
        .from('plans')
        .select('id')
        .eq('slug', input.planSlug)
        .eq('is_active', true)
        .maybeSingle();

      if (plan) {
        await db.from('subscriptions').insert({ tenant_id: tenant.id, plan_id: plan.id });
      }
    }

    return { tenantId: tenant.id, userId };
  },
};

async function uniqueSlug(companyName: string): Promise<string> {
  const db = serviceClient();
  const base = slugify(companyName) || 'workspace';
  let slug = base.slice(0, 40);
  let suffix = 0;

  while (true) {
    const { data } = await db.from('tenants').select('id').eq('slug', slug).maybeSingle();
    if (!data) return slug;
    suffix += 1;
    slug = `${base.slice(0, 40)}-${suffix}`;
  }
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
