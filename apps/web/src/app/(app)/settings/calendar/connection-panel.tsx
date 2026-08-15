'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert, Field } from '@arvo/ui';
import { disconnectCalendar, setTargetCalendar, retryFailedSyncs } from './actions';

export interface CalendarConnectionSnapshot {
  connected: boolean;
  status: string;
  accountEmail: string | null;
  calendarId: string;
  errorMessage: string | null;
  lastSyncedAt: string | null;
  failedMeetings: number;
  skippedMeetings: number;
}

/**
 * Connect / disconnect / repair for a Google Calendar connection.
 *
 * "Connect" is a plain link, not a button calling a server action: the OAuth
 * start route has to set an httpOnly state cookie and redirect to Google in one
 * response, which a server action cannot do. A link is also the honest affordance
 * — the user is about to leave the app.
 */
export function ConnectionPanel({
  connection,
  configured,
}: {
  connection: CalendarConnectionSnapshot;
  configured: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function run(action: () => Promise<void>) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      await action();
    });
  }

  if (!configured) {
    return (
      <Alert tone="steel" title="Calendar sync is not available on this deployment">
        No Google OAuth credentials are configured. Meetings your AI employees book are still
        recorded and visible on the Meetings page — they just do not reach an external calendar.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="That did not work">
          {error}
        </Alert>
      )}
      {notice && <Alert tone="teal" title="Done">{notice}</Alert>}

      {connection.status === 'error' && connection.errorMessage && (
        <Alert tone="coral" title="Calendar needs reconnecting">
          {connection.errorMessage}
        </Alert>
      )}

      {!connection.connected ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-[var(--text-secondary)]">
            Connect a Google account and every meeting your AI employees book appears on that
            calendar, with the customer invited and a Meet link attached.
          </p>
          {connection.skippedMeetings > 0 && (
            <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
              {connection.skippedMeetings} upcoming{' '}
              {connection.skippedMeetings === 1 ? 'meeting is' : 'meetings are'} waiting to sync —
              they will be added as soon as you connect.
            </p>
          )}
          <div>
            <a href="/api/integrations/google-calendar/start" className="no-underline">
              <Button variant="primary">Connect Google Calendar</Button>
            </a>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Detail label="Account" value={connection.accountEmail ?? 'Unknown'} />
            <Detail
              label="Last synced"
              value={
                connection.lastSyncedAt
                  ? new Date(connection.lastSyncedAt).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Not yet'
              }
            />
          </dl>

          <form
            action={(formData: FormData) =>
              run(async () => {
                const result = await setTargetCalendar(formData);
                if (result.ok) {
                  setNotice('Saved. New meetings will go to that calendar.');
                  router.refresh();
                } else setError(result.error.message);
              })
            }
            className="flex flex-col gap-3"
          >
            <Field
              label="Target calendar"
              name="calendarId"
              defaultValue={connection.calendarId}
              hint='Use "primary" for the account&apos;s default calendar, or paste a calendar id to use a dedicated one (for example a shared "Sales demos" calendar).'
            />
            <div>
              <Button type="submit" variant="secondary" size="sm" loading={pending}>
                Save calendar
              </Button>
            </div>
          </form>

          {connection.failedMeetings + connection.skippedMeetings > 0 && (
            <Alert
              tone="amber"
              title={`${connection.failedMeetings + connection.skippedMeetings} upcoming meetings are not on your calendar`}
            >
              <div className="mt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={pending}
                  onClick={() =>
                    run(async () => {
                      const result = await retryFailedSyncs();
                      if (result.ok) {
                        setNotice(
                          result.value.queued === 0
                            ? 'Nothing left to retry.'
                            : `Queued ${result.value.queued} meeting${result.value.queued === 1 ? '' : 's'} to sync.`,
                        );
                        router.refresh();
                      } else setError(result.error.message);
                    })
                  }
                >
                  Retry now
                </Button>
              </div>
            </Alert>
          )}

          <div
            className="flex flex-wrap gap-3 border-t pt-4"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            {/*
              `reconnect=1` forces Google's consent screen. Without it Google
              returns no refresh token for an already-authorised account, and the
              reconnect silently produces a connection that dies in an hour.
            */}
            <a href="/api/integrations/google-calendar/start?reconnect=1" className="no-underline">
              <Button variant="secondary" size="sm">
                Reconnect
              </Button>
            </a>
            <Button
              variant="ghost"
              size="sm"
              loading={pending}
              onClick={() =>
                run(async () => {
                  const result = await disconnectCalendar();
                  if (result.ok) {
                    setNotice('Disconnected. Meetings already on your calendar were left alone.');
                    router.refresh();
                  } else setError(result.error.message);
                })
              }
            >
              Disconnect
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </dt>
      <dd className="m-0 mt-1 text-[14px] text-[var(--text-primary)]">{value}</dd>
    </div>
  );
}
