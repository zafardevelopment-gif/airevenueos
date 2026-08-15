'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button, Badge } from '@arvo/ui';
import { markNotificationRead, markAllNotificationsRead } from './actions';

interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  severity: string;
  read_at: string | null;
  created_at: string;
}

export function NotificationsList({ notifications }: { notifications: Notification[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const hasUnread = notifications.some((n) => !n.read_at);

  function onMarkAll() {
    startTransition(async () => {
      await markAllNotificationsRead();
      router.refresh();
    });
  }

  function onOpen(notification: Notification) {
    if (!notification.read_at) {
      startTransition(async () => {
        await markNotificationRead(notification.id);
        router.refresh();
      });
    }
  }

  return (
    <div>
      {hasUnread && (
        <div className="flex justify-end border-b px-4 py-2" style={{ borderColor: 'var(--border-hairline)' }}>
          <Button variant="ghost" size="sm" loading={pending} onClick={onMarkAll}>
            Mark all read
          </Button>
        </div>
      )}
      <ul className="m-0 list-none p-0">
        {notifications.map((notification) => {
          const unread = !notification.read_at;
          const content = (
            <div
              className="flex items-start gap-3 px-4 py-3"
              style={{ background: unread ? 'var(--surface-2)' : 'transparent' }}
            >
              <span
                aria-hidden="true"
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: unread ? 'var(--signal-amber)' : 'transparent' }}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="m-0 text-[14px] font-medium text-[var(--text-primary)]">
                    {notification.title}
                  </p>
                  {notification.severity === 'critical' && <Badge tone="coral">Urgent</Badge>}
                </div>
                {notification.body && (
                  <p className="m-0 mt-0.5 text-[13px] text-[var(--text-secondary)]">
                    {notification.body}
                  </p>
                )}
                <p className="m-0 mt-1 font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
                  {new Date(notification.created_at).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
            </div>
          );

          return (
            <li
              key={notification.id}
              className="border-b last:border-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {notification.link ? (
                <Link
                  href={notification.link as Parameters<typeof Link>[0]['href']}
                  onClick={() => onOpen(notification)}
                  className="block no-underline"
                >
                  {content}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpen(notification)}
                  className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
