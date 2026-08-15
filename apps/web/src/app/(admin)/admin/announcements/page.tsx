import type { Metadata } from 'next';
import { Card, CardHeader, Badge, EmptyState } from '@arvo/ui';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';
import { AnnouncementForm } from './announcement-form';

export const metadata: Metadata = { title: 'Announcements' };

const SEVERITY_TONE: Record<string, 'teal' | 'amber' | 'coral' | 'steel'> = {
  info: 'steel',
  warning: 'amber',
  critical: 'coral',
};

/**
 * Announcements broadcast (screen 68).
 *
 * Platform-wide only — `audience` targeting (per-plan, per-industry) is
 * stored as a jsonb filter (migration 0018) but this admin screen does not
 * yet expose targeting controls; every announcement created here reaches
 * every tenant. Narrower targeting is a natural follow-up, not built here.
 */
export default async function AdminAnnouncementsPage() {
  await requirePlatformAdmin();
  const supabase = await supabaseServer();

  const { data: announcements } = await supabase
    .from('announcements')
    .select('id, title, body, severity, starts_at, ends_at, created_at')
    .order('created_at', { ascending: false })
    .limit(50);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Announcements
        </h1>
        <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">Broadcast to every tenant on the platform.</p>
      </div>

      <Card>
        <CardHeader title="New announcement" />
        <AnnouncementForm />
      </Card>

      <Card>
        <CardHeader title="History" />
        {(announcements ?? []).length === 0 ? (
          <EmptyState title="No announcements yet" description="Announcements you publish will appear here." />
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {(announcements ?? []).map((a) => (
              <li key={a.id} className="border-b pb-3 last:border-0" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="flex items-center gap-2">
                  <Badge tone={SEVERITY_TONE[a.severity] ?? 'steel'}>{a.severity}</Badge>
                  <p className="m-0 text-[14px] font-semibold text-[var(--text-primary)]">{a.title}</p>
                </div>
                <p className="m-0 mt-1 text-[13px] text-[var(--text-secondary)]">{a.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
