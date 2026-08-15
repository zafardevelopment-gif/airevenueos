import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/auth';

/**
 * Email confirmation callback.
 *
 * Supabase redirects here with a `code` after the user clicks the link in
 * their signup email. We exchange it for a session and — if this is the user's
 * first sign-in — provision their tenant from the metadata captured at signup.
 *
 * Provisioning happens here rather than at signup because with email
 * confirmation enabled there is no session at signup time, and
 * `provision_tenant` needs `auth.uid()`.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const authError = searchParams.get('error_description');

  if (authError) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent('That link has expired. Request a new one.')}`,
    );
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/login`);
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent('We could not confirm your email. Request a new link.')}`,
    );
  }

  // Already provisioned? Straight to the app.
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('tenant_id')
    .eq('id', data.user.id)
    .maybeSingle();

  if (profile?.tenant_id) {
    return NextResponse.redirect(`${origin}/dashboard`);
  }

  const metadata = data.user.user_metadata as {
    company_name?: string;
    industry?: string;
    full_name?: string;
    plan_slug?: string | null;
  };

  if (!metadata.company_name || !metadata.industry) {
    // Signup metadata missing — send them to complete it rather than
    // provisioning a tenant with placeholder values we would have to clean up.
    return NextResponse.redirect(`${origin}/signup/workspace`);
  }

  const { error: rpcError } = await supabase.rpc('provision_tenant', {
    p_company_name: metadata.company_name,
    p_industry: metadata.industry,
    p_full_name: metadata.full_name ?? null,
    p_plan_slug: metadata.plan_slug ?? null,
  });

  if (rpcError) {
    console.error('[auth/callback] provisioning failed', rpcError.message);
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent('Your email is confirmed but we could not finish setting up your workspace. Contact support.')}`,
    );
  }

  /*
   * The JWT was minted before the profile row existed, so it carries no
   * tenant_id and every RLS policy would deny this user. Refreshing the
   * session re-runs the access token hook and picks up the new claims.
   */
  await supabase.auth.refreshSession();

  return NextResponse.redirect(`${origin}/onboarding/1`);
}
