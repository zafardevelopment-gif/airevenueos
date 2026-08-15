/**
 * ⚠️  THE ONLY PLACE A SERVICE-ROLE CLIENT MAY BE CONSTRUCTED.
 *
 * A service-role client bypasses Row Level Security completely. Every tenant
 * isolation guarantee in this product — the policies, the JWT claims, the
 * whole security model — does not apply to queries made with it.
 *
 * This file is excluded from the `no-restricted-syntax` lint rule that bans
 * service-role construction elsewhere. That exclusion is the point: there is
 * exactly one door, and it is this one.
 *
 * Do not export `serviceClient` beyond this package. Consumers get
 * `TenantScopedClient`, which cannot express a cross-tenant query.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { clientEnv, serverEnv } from '@arvo/config';
import type { Database } from '../generated/database.types';

let cached: SupabaseClient<Database> | undefined;

/**
 * @internal Use `TenantScopedClient.for(tenantId)` instead.
 *
 * Legitimate direct uses are limited to: tenant provisioning (no tenant exists
 * yet), platform-admin cross-tenant reads, and the audit logger (which must be
 * able to write about any tenant).
 */
export function serviceClient(): SupabaseClient<Database> {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Service-role client was constructed in browser code. This would expose ' +
        'a key that bypasses all tenant isolation. Move this to a server action.',
    );
  }

  cached ??= createClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    serverEnv().SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { 'x-client-info': 'arvo-service' } },
    },
  );

  return cached;
}
