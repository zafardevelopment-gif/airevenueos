import type { Metadata } from 'next';
import Link from 'next/link';
import {
  StatTile,
  Card,
  CardHeader,
  ShiftBoard,
  Button,
  Alert,
  type ShiftBoardEmployee,
} from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Overview' };

/**
 * Home dashboard (screen 17).
 *
 * Answers three questions in order: how are we doing today, who is working
 * right now, and what needs me. The Shift Board sits above the fold because
 * "who is working" is the product's core promise.
 *
 * Metrics read zero until Phase 3 ships conversations. That is deliberate —
 * showing real zeroes with an explanation is honest; showing sample data
 * teaches people to distrust the numbers later.
 */
export default async function DashboardPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: tenant } = await supabase
    .from('tenants')
    .select('name, onboarded_at, onboarding_step')
    .eq('id', session.tenantId)
    .maybeSingle();

  const [{ data: profile }, { data: employeeRows }, { count: knowledgeCount }] =
    await Promise.all([
      supabase
        .from('user_profiles')
        .select('full_name')
        .eq('id', session.userId)
        .maybeSingle(),
      supabase
        .from('ai_employees')
        .select('id, name, department, languages, status')
        .eq('tenant_id', session.tenantId)
        .is('deleted_at', null)
        .order('created_at')
        .limit(6),
      supabase
        .from('kb_documents')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', session.tenantId)
        .eq('status', 'indexed')
        .is('deleted_at', null),
    ]);

  /*
   * Every employee shows as idle until Phase 3.
   *
   * Live status needs the conversation engine to report what each one is
   * actually doing. Inventing "on call" states here would make the Shift
   * Board — the product's signature element — a lie on day one.
   */
  const employees: ShiftBoardEmployee[] = (employeeRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    status: row.status === 'active' ? 'idle' : 'paused',
    ...(row.department && { department: row.department }),
    languages: row.languages,
  }));

  const firstName = profile?.full_name?.split(' ')[0] ?? 'there';
  const needsOnboarding = !tenant?.onboarded_at;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          {greeting()}, {firstName}
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
          Here is what your AI employees are doing today.
        </p>
      </div>

      {needsOnboarding && (
        <Alert
          tone="amber"
          title="Finish setting up to go live"
          action={
            <Link href="/onboarding/1" className="no-underline">
              <Button variant="primary" size="sm">
                Continue setup
              </Button>
            </Link>
          }
        >
          Add your products and knowledge so your first AI employee can start
          selling. You can test everything in sandbox before anything goes out.
        </Alert>
      )}

      <section aria-label="Today's numbers">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile label="Calls" value="0" hint="Voice starts in a later phase" />
          <StatTile label="Connected" value="0" hint="No calls yet" />
          <StatTile label="Meetings" value="0" hint="No meetings booked yet" />
          <StatTile label="Pipeline" value="₹0" hint="No deals yet" />
        </div>
      </section>

      <section aria-label="Your AI employees">
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
            Your AI employees
          </h2>
          {employees.length > 0 && (
            <Link
              href="/employees"
              className="text-[13px] text-[var(--signal-amber)] no-underline hover:underline"
            >
              View all →
            </Link>
          )}
        </div>

        <ShiftBoard
          employees={employees}
          density="compact"
          emptyAction={
            <Link href="/onboarding/1" className="no-underline">
              <Button variant="primary">Create your first employee</Button>
            </Link>
          }
        />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Needs your attention" />
          <p className="m-0 text-[14px] text-[var(--text-secondary)]">
            Nothing right now. When a customer asks for a human or a message fails,
            it will show up here.
          </p>
        </Card>

        <Card>
          <CardHeader title="Your knowledge" />
          {(knowledgeCount ?? 0) === 0 ? (
            <p className="m-0 text-[14px] text-[var(--text-secondary)]">
              Nothing indexed yet. Your AI will say it needs to check almost
              everything until you{' '}
              <Link href="/knowledge" className="text-[var(--signal-amber)]">
                add documents
              </Link>
              .
            </p>
          ) : (
            <p className="m-0 text-[14px] text-[var(--text-secondary)]">
              {knowledgeCount} document{knowledgeCount === 1 ? '' : 's'} indexed.{' '}
              <Link href="/sandbox" className="text-[var(--signal-amber)]">
                Try asking your AI something
              </Link>
              .
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
