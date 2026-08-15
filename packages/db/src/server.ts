import { createServerClient } from '@supabase/ssr';
import { createBrowserClient } from '@supabase/ssr';
import { clientEnv } from '@arvo/config';
import type { Database } from './generated/database.types';

/**
 * Request-scoped Supabase clients.
 *
 * These use the ANON key and carry the user's session, so **RLS is the
 * authorization layer for the entire first-party app**. Page code never writes
 * `where tenant_id = ...` — it cannot see other tenants' rows even if it tries.
 * That is deliberate: authorization a developer must remember is authorization
 * that eventually gets forgotten.
 */

/**
 * Structurally matches Next's `ReadonlyRequestCookies` without importing from
 * `next/headers` — this package must stay framework-agnostic so the worker and
 * media planes can use it too.
 */
type CookieStore = {
  getAll(): { name: string; value: string }[];
  // Deliberately loose: Next's ReadonlyRequestCookies has three overloads for
  // `set`, and naming a narrower signature here makes it structurally
  // incompatible. We only ever call it with (name, value, options).
  set: (...args: never) => unknown;
};

type CookieToSet = {
  name: string;
  value: string;
  options?: Record<string, unknown>;
};

/**
 * Named so consumers can annotate their own helpers.
 *
 * Without an explicit name here, TypeScript infers a type referencing this
 * package's internal file path, which is not portable across the monorepo
 * (TS2742) and breaks the moment another package wraps this function.
 */
export type ArvoSupabaseClient = ReturnType<typeof createServerSupabase>;

/** For server components, server actions, and route handlers. */
export function createServerSupabase(cookies: CookieStore) {
  return createServerClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => cookies.getAll(),
        setAll: (list: CookieToSet[]) => {
          try {
            for (const { name, value, options } of list) {
              (cookies.set as (n: string, v: string, o?: unknown) => void)(
                name,
                value,
                options,
              );
            }
          } catch {
            // Server components cannot set cookies. Middleware refreshes the
            // session instead, so this is safe to ignore here.
          }
        },
      },
    },
  );
}

/** For client components. */
export function createBrowserSupabase() {
  return createBrowserClient<Database>(
    clientEnv.NEXT_PUBLIC_SUPABASE_URL,
    clientEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/** Claims injected by the custom access token hook (migration 0005). */
export interface ArvoClaims {
  sub: string;
  tenant_id: string | null;
  user_role: 'owner' | 'admin' | 'manager' | 'agent' | 'viewer';
  is_platform_admin: boolean;
  act_as_tenant?: string | null;
  impersonation_write?: boolean;
}

/**
 * Reads verified claims from the session.
 *
 * Uses `getUser()` rather than `getSession()`: getSession reads the cookie
 * without contacting the auth server, so its contents are attacker-controllable
 * in a way that matters for authorization decisions. getUser validates the JWT
 * server-side.
 */
export async function getClaims(
  supabase: ReturnType<typeof createServerSupabase>,
): Promise<ArvoClaims | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;

  const raw = data.user.app_metadata as Record<string, unknown>;
  const session = await supabase.auth.getSession();
  const token = session.data.session?.access_token;

  // Claims live in the JWT payload, not app_metadata, because the access token
  // hook writes them there.
  let payload: Record<string, unknown> = raw;
  if (token) {
    try {
      const [, body] = token.split('.');
      if (body) {
        payload = JSON.parse(
          Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(),
        ) as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }

  return {
    sub: data.user.id,
    tenant_id: (payload.tenant_id as string | null) ?? null,
    user_role: (payload.user_role as ArvoClaims['user_role']) ?? 'viewer',
    is_platform_admin: payload.is_platform_admin === true,
    act_as_tenant: (payload.act_as_tenant as string | null) ?? null,
    impersonation_write: payload.impersonation_write === true,
  };
}
