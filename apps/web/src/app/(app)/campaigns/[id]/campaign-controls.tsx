'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Alert } from '@arvo/ui';
import { startCampaign, pauseCampaign, stopCampaign } from '../actions';

export function CampaignControls({
  campaignId,
  status,
  canManage,
}: {
  campaignId: string;
  status: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!canManage) return null;

  function onStart() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await startCampaign(campaignId);
      if (result.ok) {
        setNotice(`Running — ${result.value.matched} matching leads added.`);
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  function onPause() {
    setError(null);
    startTransition(async () => {
      const result = await pauseCampaign(campaignId);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  function onStop() {
    setError(null);
    startTransition(async () => {
      const result = await stopCampaign(campaignId);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <Card>
      {error && (
        <div className="mb-3">
          <Alert tone="coral" title="Could not complete that">
            {error}
          </Alert>
        </div>
      )}
      {notice && (
        <div className="mb-3">
          <Alert tone="teal" title="Done">
            {notice}
          </Alert>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(status === 'draft' || status === 'paused') && (
          <Button variant="primary" size="sm" loading={pending} onClick={onStart}>
            {status === 'draft' ? 'Start campaign' : 'Resume'}
          </Button>
        )}
        {status === 'running' && (
          <Button variant="secondary" size="sm" loading={pending} onClick={onPause}>
            Pause
          </Button>
        )}
        {(status === 'running' || status === 'paused') && (
          <Button variant="danger" size="sm" loading={pending} onClick={onStop}>
            Stop
          </Button>
        )}
      </div>
    </Card>
  );
}
