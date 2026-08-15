/**
 * ⚠️  Media-plane-local service-role client.
 *
 * Mirrors packages/db/src/internal/service-client.ts and apps/worker's copy.
 * Not imported from @arvo/db because that client is wired for Next's request
 * lifecycle; the media plane is a long-running process managing many
 * concurrent call sessions, closer in shape to the worker than to the web app.
 *
 * Same rule as everywhere else: this is the only file in apps/media allowed
 * to construct a service-role client. Call sessions use TenantScopedClient.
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
