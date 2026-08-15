'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Button, Alert } from '@arvo/ui';
import { takeOverConversation, endTakeover } from '../actions';

export function TakeoverPanel({
  conversationId,
  status,
  canTakeOver,
}: {
  conversationId: string;
  status: string;
  canTakeOver: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!canTakeOver) return null;

  function onTakeOver() {
    setError(null);
    startTransition(async () => {
      const result = await takeOverConversation(conversationId);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  function onEnd() {
    setError(null);
    startTransition(async () => {
      const result = await endTakeover(conversationId);
      if (result.ok) {
        router.push('/live');
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <Card>
      <CardHeader title="Human takeover" />

      {error && (
        <div className="mb-3">
          <Alert tone="coral" title="Could not complete that">
            {error}
          </Alert>
        </div>
      )}

      {status === 'escalated' ? (
        <>
          <p className="m-0 mb-3 text-[13px] text-[var(--text-secondary)]">
            This call is waiting for you. Taking over stops the AI from replying.
          </p>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" loading={pending} onClick={onTakeOver}>
              Take over now
            </Button>
            <Button variant="ghost" size="sm" loading={pending} onClick={onEnd}>
              Mark resolved
            </Button>
          </div>
        </>
      ) : status === 'active' ? (
        <>
          <p className="m-0 mb-3 text-[13px] text-[var(--text-secondary)]">
            Your AI employee is handling this call. Step in if it needs help.
          </p>
          <Button variant="secondary" size="sm" loading={pending} onClick={onTakeOver}>
            Take over
          </Button>
        </>
      ) : (
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">This call has ended.</p>
      )}
    </Card>
  );
}
