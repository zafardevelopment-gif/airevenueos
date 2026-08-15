import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { signOut } from '@/app/(auth)/actions';
import { supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Account suspended' };

/**
 * Shown when a tenant's status is `suspended`.
 *
 * Deliberately outside the app shell — rendering the nav rail around a dead
 * workspace suggests parts of it still work. The tone stays neutral: suspension
 * is usually a billing matter, and the person reading this is often not the
 * person who caused it.
 *
 * The `(app)` layout is what actually redirects a suspended tenant here — but
 * this route is still directly navigable by URL, so it re-checks status
 * itself rather than trusting that every visitor arrived via that redirect.
 * Without this, a non-suspended user who bookmarks or guesses the URL would
 * see a false "on hold" message with no way back in.
 */
export default async function AccountSuspendedPage() {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();

  if (!data.user) redirect('/login');

  const { data: profile } = await supabase
    .from('user_profiles')
    .select('tenant_id')
    .eq('id', data.user.id)
    .maybeSingle();

  const { data: tenant } = profile?.tenant_id
    ? await supabase
        .from('tenants')
        .select('name, status, suspended_reason')
        .eq('id', profile.tenant_id)
        .maybeSingle()
    : { data: null };

  // Not actually suspended (or no tenant at all) — this page has nothing to
  // show them. Send them somewhere real rather than a scary false message.
  if (tenant?.status !== 'suspended') redirect('/dashboard');

  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="w-full max-w-md text-center">
        <div
          className="mx-auto mb-5 grid h-11 w-11 place-items-center rounded-full border"
          style={{
            background: 'var(--coral-tint)',
            borderColor: 'var(--coral-tint-border)',
            color: 'var(--ember-coral)',
          }}
          aria-hidden="true"
        >
          !
        </div>

        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[26px] font-semibold text-[var(--text-primary)]">
          {tenant?.name ? `${tenant.name} is on hold` : 'Your workspace is on hold'}
        </h1>

        <p className="mt-3 text-[15px] leading-[23px] text-[var(--text-secondary)]">
          Your AI employees have stopped and campaigns are paused. Your data is
          safe and nothing has been deleted.
        </p>

        {tenant?.suspended_reason && (
          <div
            className="mt-5 rounded-md border p-4 text-left"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
          >
            <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
              Reason
            </p>
            <p className="m-0 mt-1 text-[14px] text-[var(--text-primary)]">
              {tenant.suspended_reason}
            </p>
          </div>
        )}

        <p className="mt-5 text-[14px] text-[var(--text-secondary)]">
          Contact support to get this resolved.
        </p>

        <form action={signOut} className="mt-6">
          <button
            type="submit"
            className="cursor-pointer rounded-md border bg-transparent px-4 py-2 text-[14px] text-[var(--text-secondary)]"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            Sign out
          </button>
        </form>
      </div>
    </main>
  );
}
