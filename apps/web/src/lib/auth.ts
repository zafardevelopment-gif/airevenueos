import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  createServerSupabase,
  getClaims,
  type ArvoClaims,
  type ArvoSupabaseClient,
} from '@arvo/db/server';
import { roleCan, type UserRole } from '@arvo/config';

/**
 * Page-level auth guards.
 *
 * These are the real enforcement point in the app tier — middleware only
 * redirects. Every authenticated page calls one of these; the returned claims
 * are then used for capability checks in the UI.
 *
 * Note that even these are a *second* line of defence. The database enforces
 * tenant isolation through RLS regardless of what the app tier believes, which
 * is why a bug here is a UX failure rather than a data breach.
 */

export async function supabaseServer(): Promise<ArvoSupabaseClient> {
  const store = await cookies();
  return createServerSupabase(store);
}

export interface Session {
  claims: ArvoClaims;
  /** The tenant whose data this request may touch (impersonation target if any). */
  tenantId: string;
  userId: string;
  role: UserRole;
  isImpersonating: boolean;
}

/**
 * Requires a signed-in user with a provisioned tenant.
 *
 * A user without `tenant_id` is mid-signup — their profile row does not exist
 * yet, so every RLS policy would deny them and they would see a confusing
 * empty app. Send them to finish creating the workspace instead.
 */
export async function requireSession(): Promise<Session> {
  const supabase = await supabaseServer();
  const claims = await getClaims(supabase);

  if (!claims) redirect('/login');

  const effectiveTenant = claims.act_as_tenant ?? claims.tenant_id;
  if (!effectiveTenant) redirect('/signup/workspace');

  return {
    claims,
    tenantId: effectiveTenant,
    userId: claims.sub,
    role: claims.user_role,
    isImpersonating: Boolean(claims.act_as_tenant),
  };
}

/**
 * Requires platform-admin rights.
 *
 * Rejects while impersonating: an admin viewing a tenant's data must not also
 * hold platform powers in the same session. Mixing the two is how an admin
 * accidentally performs a platform action believing they are acting inside
 * one tenant.
 */
export async function requirePlatformAdmin(): Promise<Session> {
  const session = await requireSession();

  if (!session.claims.is_platform_admin || session.isImpersonating) {
    redirect('/dashboard');
  }

  return session;
}

/**
 * Requires a capability.
 *
 * Prefer hiding or disabling an action the user cannot perform over letting
 * them click into a rejection — but call this on the page too, since a hidden
 * button is not access control.
 */
export async function requireCapability(capability: string): Promise<Session> {
  const session = await requireSession();

  if (!roleCan(session.role, capability)) {
    // Query string is built at runtime, so typedRoutes cannot verify it; the
    // path itself is a known route.
    redirect(`/dashboard?denied=${encodeURIComponent(capability)}` as '/dashboard');
  }

  return session;
}

/** Non-redirecting read, for pages that render differently when signed out. */
export async function optionalSession(): Promise<Session | null> {
  const supabase = await supabaseServer();
  const claims = await getClaims(supabase);
  if (!claims) return null;

  const effectiveTenant = claims.act_as_tenant ?? claims.tenant_id;
  if (!effectiveTenant) return null;

  return {
    claims,
    tenantId: effectiveTenant,
    userId: claims.sub,
    role: claims.user_role,
    isImpersonating: Boolean(claims.act_as_tenant),
  };
}
