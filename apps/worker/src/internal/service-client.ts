/**
 * ⚠️  Worker-local service-role client.
 *
 * This mirrors packages/db/src/internal/service-client.ts rather than
 * importing it, because @arvo/db's client is wired for Next's environment
 * (cookies, request scoping) and the worker is a long-running Node process
 * with none of that.
 *
 * Same rule applies: nothing outside this file may construct a service-role
 * client. All data access goes through TenantScopedClient.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@arvo/db';

let cached: SupabaseClient<Database> | undefined;

export function serviceClient(): SupabaseClient<Database> {
  cached ??= createClient<Database>(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  return cached;
}
