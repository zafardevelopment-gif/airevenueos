import { redirect } from 'next/navigation';
import { OpsTicker, type TickerEvent } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { NavRail, MobileNav } from '@/components/nav-rail';
import { AppHeader } from '@/components/app-header';
import { ImpersonationBanner } from '@/components/impersonation-banner';

/**
 * Authenticated app shell: nav rail, header, ops ticker, content.
 *
 * The tenant lookup here also acts as a live RLS check — if claims and
 * policies ever disagree, the query returns nothing and we sign the user out
 * rather than rendering a shell around data we could not fetch.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: tenant } = await supabase
    .from('tenants')
    .select('id, name, status, onboarded_at')
    .eq('id', session.tenantId)
    .maybeSingle();

  if (!tenant) redirect('/login');

  const { count: unreadNotifications } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);

  // A suspended tenant keeps read access to billing only; everything else
  // would imply the service is still running for them.
  if (tenant.status === 'suspended') redirect('/account-suspended');

  // Phase 2 will populate this from Supabase Realtime. Empty for now, which
  // renders the ticker's "no activity yet" invitation rather than fake data.
  const tickerEvents: TickerEvent[] = [];

  return (
    <div className="flex min-h-dvh">
      <NavRail tenantName={tenant.name} />

      <div className="flex min-w-0 flex-1 flex-col">
        {session.isImpersonating && (
          <ImpersonationBanner
            tenantName={tenant.name}
            canWrite={session.claims.impersonation_write === true}
          />
        )}

        <AppHeader
          tenantName={tenant.name}
          userRole={session.role}
          isPlatformAdmin={session.claims.is_platform_admin}
          unreadNotifications={unreadNotifications ?? 0}
        />

        <OpsTicker events={tickerEvents} />

        <main
          id="main-content"
          className="flex-1 px-4 pb-20 pt-6 md:px-6 md:pb-6"
          style={{ maxWidth: 'var(--content-max-width)' }}
        >
          {children}
        </main>
      </div>

      <MobileNav />
    </div>
  );
}
