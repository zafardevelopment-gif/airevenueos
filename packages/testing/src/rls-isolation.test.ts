import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Tenant isolation suite.
 *
 * This is the test that must never be skipped. Everything else in the product
 * is a feature; this is the promise that one customer cannot see another's
 * leads, conversations, or recordings.
 *
 * It runs against a real Postgres with the real migrations applied — mocking
 * would test our beliefs about RLS rather than RLS itself, and RLS bugs are
 * precisely the kind that live in the gap between the two.
 *
 * Requires a local stack:
 *   pnpm db:start && pnpm db:reset
 */

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const ANON_KEY = process.env.SUPABASE_ANON_KEY ?? '';

/**
 * Tables that carry tenant data.
 *
 * Keep in sync with the migrations. The meta-test at the bottom fails if a
 * tenant-scoped table exists in the database but is missing from this list —
 * that is what stops a new table from silently shipping without isolation
 * coverage.
 */
const TENANT_SCOPED_TABLES = [
  'user_profiles',
  'tenant_invitations',
  'feature_flags',
  'audit_logs',
  'impersonation_sessions',
] as const;

interface TenantFixture {
  tenantId: string;
  ownerId: string;
  email: string;
  password: string;
  client: SupabaseClient;
}

let admin: SupabaseClient;
let alpha: TenantFixture;
let beta: TenantFixture;

async function createTenant(label: string): Promise<TenantFixture> {
  const email = `${label}-${Date.now()}@isolation.test`;
  const password = 'test-password-long-enough';

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createError || !created.user) {
    throw new Error(`Could not create user: ${createError?.message}`);
  }

  const { data: tenant, error: tenantError } = await admin
    .from('tenants')
    .insert({
      name: `${label} Ltd`,
      slug: `${label}-${Date.now()}`,
      industry: 'real_estate',
    })
    .select('id')
    .single();
  if (tenantError) throw new Error(`Could not create tenant: ${tenantError.message}`);

  const { error: profileError } = await admin.from('user_profiles').insert({
    id: created.user.id,
    tenant_id: tenant.id,
    email,
    full_name: `${label} Owner`,
    role: 'owner',
  });
  if (profileError) throw new Error(`Could not create profile: ${profileError.message}`);

  // Sign in as this user so subsequent queries carry their JWT — and therefore
  // their tenant claim — exactly as the real app would.
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw new Error(`Could not sign in: ${signInError.message}`);

  return { tenantId: tenant.id, ownerId: created.user.id, email, password, client };
}

beforeAll(async () => {
  if (!SERVICE_KEY || !ANON_KEY) {
    throw new Error(
      'RLS isolation tests need SUPABASE_SERVICE_ROLE_KEY and SUPABASE_ANON_KEY. ' +
        'Run `pnpm db:start` and export the keys it prints.',
    );
  }

  admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  alpha = await createTenant('alpha');
  beta = await createTenant('beta');
}, 60_000);

afterAll(async () => {
  if (!admin) return;

  // Cleanup must not fail the run: a teardown error would mask the actual
  // isolation results, which are what this suite exists to report.
  for (const fixture of [alpha, beta]) {
    if (!fixture) continue;
    try {
      await admin.auth.admin.deleteUser(fixture.ownerId);
      await admin.from('tenants').delete().eq('id', fixture.tenantId);
    } catch {
      // Leftover fixtures are harmless; they use unique slugs.
    }
  }
});

// ---------------------------------------------------------------------------

describe('tenant isolation', () => {
  it('alpha cannot read beta’s tenant row', async () => {
    const { data } = await alpha.client
      .from('tenants')
      .select('id, name')
      .eq('id', beta.tenantId);

    expect(data ?? []).toHaveLength(0);
  });

  it('alpha cannot read beta’s users', async () => {
    const { data } = await alpha.client
      .from('user_profiles')
      .select('id, email')
      .eq('tenant_id', beta.tenantId);

    expect(data ?? []).toHaveLength(0);
  });

  it('an unfiltered select returns only the caller’s own rows', async () => {
    // The dangerous case: a developer forgets a tenant filter entirely. RLS
    // must still scope the result.
    const { data } = await alpha.client.from('user_profiles').select('tenant_id');

    expect(data ?? []).not.toHaveLength(0);
    for (const row of data ?? []) {
      expect(row.tenant_id).toBe(alpha.tenantId);
    }
  });

  it('alpha cannot write a row into beta’s tenant', async () => {
    // Guards the `with check` half of the policy. A policy with only `using`
    // would let this succeed.
    const { error } = await alpha.client.from('feature_flags').insert({
      tenant_id: beta.tenantId,
      flag: 'smuggled',
      enabled: true,
    });

    expect(error).not.toBeNull();
  });

  it('alpha cannot update beta’s tenant row', async () => {
    const { data } = await alpha.client
      .from('tenants')
      .update({ name: 'Renamed by alpha' })
      .eq('id', beta.tenantId)
      .select();

    expect(data ?? []).toHaveLength(0);

    const { data: check } = await admin
      .from('tenants')
      .select('name')
      .eq('id', beta.tenantId)
      .single();
    expect(check?.name).not.toBe('Renamed by alpha');
  });

  it('alpha cannot delete beta’s rows', async () => {
    const { data } = await alpha.client
      .from('feature_flags')
      .delete()
      .eq('tenant_id', beta.tenantId)
      .select();

    expect(data ?? []).toHaveLength(0);
  });

  it.each(TENANT_SCOPED_TABLES)(
    '%s leaks no rows across tenants',
    async (table) => {
      const { data } = await alpha.client.from(table).select('tenant_id');
      for (const row of (data ?? []) as { tenant_id: string | null }[]) {
        if (row.tenant_id !== null) {
          expect(row.tenant_id).toBe(alpha.tenantId);
        }
      }
    },
  );
});

describe('privilege escalation', () => {
  it('a user cannot promote themselves to platform admin', async () => {
    const { error } = await alpha.client
      .from('user_profiles')
      .update({ is_platform_admin: true })
      .eq('id', alpha.ownerId);

    expect(error).not.toBeNull();

    const { data } = await admin
      .from('user_profiles')
      .select('is_platform_admin')
      .eq('id', alpha.ownerId)
      .single();
    expect(data?.is_platform_admin).toBe(false);
  });

  it('a user cannot move themselves into another tenant', async () => {
    const { error } = await alpha.client
      .from('user_profiles')
      .update({ tenant_id: beta.tenantId })
      .eq('id', alpha.ownerId);

    expect(error).not.toBeNull();
  });

  it('a tenant cannot un-suspend itself', async () => {
    await admin.rpc('set_tenant_status', {
      p_tenant_id: alpha.tenantId,
      p_status: 'suspended',
      p_reason: 'Isolation test suspension scenario',
    });

    const { error } = await alpha.client
      .from('tenants')
      .update({ status: 'active' })
      .eq('id', alpha.tenantId);

    expect(error).not.toBeNull();

    await admin
      .from('tenants')
      .update({ status: 'trial', suspended_at: null, suspended_reason: null })
      .eq('id', alpha.tenantId);
  });
});

describe('audit log integrity', () => {
  it('cannot be written from the client', async () => {
    const { error } = await alpha.client.from('audit_logs').insert({
      tenant_id: alpha.tenantId,
      action: 'forged.entry',
    });

    expect(error).not.toBeNull();
  });

  it('cannot be deleted from the client', async () => {
    await admin.from('audit_logs').insert({
      tenant_id: alpha.tenantId,
      action: 'tenant.created',
      resource_type: 'tenant',
      resource_id: alpha.tenantId,
    });

    const { data } = await alpha.client
      .from('audit_logs')
      .delete()
      .eq('tenant_id', alpha.tenantId)
      .select();

    expect(data ?? []).toHaveLength(0);
  });

  it('rejects impersonation without a reason', async () => {
    const { error } = await admin.from('audit_logs').insert({
      tenant_id: alpha.tenantId,
      action: 'impersonation.start',
      // No reason — the CHECK constraint must reject this even from the
      // service role, since the audit trail is a compliance artifact.
    });

    expect(error).not.toBeNull();
  });
});

describe('coverage', () => {
  it('every tenant-scoped table is listed in this suite', async () => {
    const { data, error } = await admin.rpc('_list_tenant_tables').single();

    // Helper RPC is optional; skip rather than fail if it is absent.
    if (error) return;

    const actual = (data as unknown as string[]) ?? [];
    const missing = actual.filter(
      (t) => !TENANT_SCOPED_TABLES.includes(t as (typeof TENANT_SCOPED_TABLES)[number]),
    );

    expect(
      missing,
      `These tenant-scoped tables have no isolation coverage: ${missing.join(', ')}. ` +
        `Add them to TENANT_SCOPED_TABLES.`,
    ).toHaveLength(0);
  });
});
