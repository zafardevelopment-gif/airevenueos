import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Badge, EmptyState, Alert } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';

export const metadata: Metadata = { title: 'Meetings' };

const STATUS_TONE: Record<string, 'teal' | 'amber' | 'coral' | 'steel'> = {
  scheduled: 'steel',
  confirmed: 'teal',
  rescheduled: 'amber',
  cancelled: 'coral',
  completed: 'teal',
  no_show: 'coral',
};

/**
 * Calendar / demo scheduling view (screen 48).
 *
 * Meetings exist here independent of any calendar sync — the `book_meeting`
 * tool (packages/core/src/conversation/tools.ts) writes a row the moment the
 * AI and customer agree on a time. `provider`/`external_event_id` are null
 * until a real Google/Outlook OAuth connection exists (screen 49); this list
 * is not waiting on that to be useful.
 */
export default async function MeetingsPage() {
  const session = await requireSession();
  const supabase = await supabaseServer();

  const { data: meetings } = await supabase
    .from('meetings')
    .select('id, title, starts_at, ends_at, status, provider, lead_id, sync_status, meeting_url')
    .eq('tenant_id', session.tenantId)
    .order('starts_at', { ascending: true });

  const leadIds = [...new Set((meetings ?? []).map((m) => m.lead_id).filter((id): id is string => Boolean(id)))];
  const { data: leads } =
    leadIds.length > 0
      ? await supabase.from('leads').select('id, full_name, phone_e164').in('id', leadIds)
      : { data: [] };
  const leadById = new Map((leads ?? []).map((l) => [l.id, l]));

  /*
   * Only upcoming meetings matter here. A past meeting that never synced is no
   * longer actionable, and warning about it just trains people to ignore the
   * banner. `failed` and `skipped` are separated because they need different
   * copy — one is broken, the other simply has no calendar to go to.
   */
  const nowMs = Date.now();
  const upcoming = (meetings ?? []).filter(
    (m) =>
      new Date(m.starts_at).getTime() >= nowMs &&
      ['scheduled', 'confirmed', 'rescheduled'].includes(m.status),
  );
  const failedCount = upcoming.filter((m) => m.sync_status === 'failed').length;
  const skippedCount = upcoming.filter((m) => m.sync_status === 'skipped').length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Meetings
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            Demos and calls your AI employees have booked.
          </p>
        </div>
        <Link
          href="/settings/calendar"
          className="text-[13px] text-[var(--signal-amber)] no-underline hover:underline"
        >
          Calendar settings →
        </Link>
      </div>

      {failedCount > 0 && (
        <Alert
          tone="coral"
          title={`${failedCount} upcoming ${failedCount === 1 ? 'meeting' : 'meetings'} did not reach your calendar`}
        >
          The meetings are safely recorded here, but nobody will see a calendar reminder for them.{' '}
          <Link href="/settings/calendar" className="text-[var(--signal-amber)]">
            Check your calendar connection
          </Link>
          .
        </Alert>
      )}

      {failedCount === 0 && skippedCount > 0 && (
        <Alert tone="steel" title="No calendar is connected">
          {skippedCount} upcoming {skippedCount === 1 ? 'meeting is' : 'meetings are'} recorded here
          but not on any calendar.{' '}
          <Link href="/settings/calendar" className="text-[var(--signal-amber)]">
            Connect Google Calendar
          </Link>{' '}
          and they will be added automatically.
        </Alert>
      )}

      {(meetings ?? []).length === 0 ? (
        <EmptyState
          title="No meetings booked yet"
          description="When your AI books a demo or call, it will show up here."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {(meetings ?? []).map((meeting) => {
            const lead = meeting.lead_id ? leadById.get(meeting.lead_id) : undefined;
            return (
              <Card key={meeting.id}>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="m-0 text-[15px] font-semibold text-[var(--text-primary)]">{meeting.title}</p>
                    <p className="m-0 mt-0.5 text-[12px] text-[var(--text-tertiary)]">
                      {new Date(meeting.starts_at).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                      {lead && ` · ${lead.full_name ?? lead.phone_e164 ?? 'Unknown lead'}`}
                    </p>
                    {meeting.meeting_url && (
                      <a
                        href={meeting.meeting_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-block text-[12px] text-[var(--signal-amber)] no-underline hover:underline"
                      >
                        Join video call →
                      </a>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {meeting.sync_status === 'failed' && <Badge tone="coral">not on calendar</Badge>}
                    <Badge tone={STATUS_TONE[meeting.status] ?? 'steel'}>
                      {meeting.status.replace('_', ' ')}
                    </Badge>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
