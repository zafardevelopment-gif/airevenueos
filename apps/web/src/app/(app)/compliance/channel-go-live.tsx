'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert } from '@arvo/ui';
import { setChannelLive } from './actions';

/**
 * Go-live control for a single channel.
 *
 * The button is disabled until the database says the channel is ready, and the
 * blocking reason is shown verbatim. The server re-checks regardless — this is
 * a better error message, not the gate.
 */
export function ChannelGoLive({
  channelId,
  channelLabel,
  state,
  ready,
  detail,
  canManage,
}: {
  channelId: string;
  channelLabel: string;
  state: string;
  ready: boolean;
  detail: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (state === 'live') {
    return (
      <p className="m-0 mt-4 text-[13px] text-[var(--circuit-teal)]">
        {channelLabel} is live and reaching real customers.
      </p>
    );
  }

  if (!canManage) {
    return (
      <p className="m-0 mt-4 text-[13px] text-[var(--text-tertiary)]">
        An owner or admin on your team can take this live.
      </p>
    );
  }

  function onGoLive() {
    setError(null);
    startTransition(async () => {
      const result = await setChannelLive(channelId);
      if (result.ok) {
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <div className="mt-4">
      {error && (
        <div className="mb-3">
          <Alert tone="coral" title="Could not go live">
            {error}
          </Alert>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" onClick={onGoLive} loading={pending} disabled={!ready}>
          Take {channelLabel} live
        </Button>

        {!ready && detail && (
          <span className="text-[13px] text-[var(--text-tertiary)]">{detail}</span>
        )}
      </div>
    </div>
  );
}
