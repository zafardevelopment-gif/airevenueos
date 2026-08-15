import type { Metadata } from 'next';
import { Card, EmptyState } from '@arvo/ui';
import { requireSession, supabaseServer } from '@/lib/auth';
import { NotificationsList } from './notifications-list';

export const metadata: Metadata = { title: 'Notifications' };

/**
 * Notifications center (screen 18).
 *
 * `notifications_select` (migration 0015) returns a user's own notifications
 * plus any tenant-wide ones (`user_id is null`) — this query relies entirely
 * on that policy rather than filtering by user here, so it stays correct if
 * the policy's definition of "mine" ever changes.
 */
export default async function NotificationsPage() {
  await requireSession();
  const supabase = await supabaseServer();

  const { data: notifications } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(100);

  const list = notifications ?? [];
  const unreadCount = list.filter((n) => !n.read_at).length;

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
            Notifications
          </h1>
          <p className="m-0 mt-1 text-[15px] text-[var(--text-secondary)]">
            {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
          </p>
        </div>
      </div>

      {list.length === 0 ? (
        <EmptyState
          title="Nothing yet"
          description="Escalations, campaign updates and compliance alerts will show up here."
        />
      ) : (
        <Card padded={false}>
          <NotificationsList notifications={list} />
        </Card>
      )}
    </div>
  );
}
