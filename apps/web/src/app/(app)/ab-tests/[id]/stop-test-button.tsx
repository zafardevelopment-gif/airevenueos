'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert } from '@arvo/ui';
import { stopAbTest } from '../actions';

export function StopTestButton({ testId }: { testId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onStop() {
    setError(null);
    startTransition(async () => {
      const result = await stopAbTest(testId);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {error && (
        <Alert tone="coral" title="Could not stop that test">
          {error}
        </Alert>
      )}
      <div>
        <Button variant="secondary" loading={pending} onClick={onStop}>
          Stop test and call a winner
        </Button>
      </div>
    </div>
  );
}
