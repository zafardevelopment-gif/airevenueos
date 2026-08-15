'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@arvo/ui';
import { deactivateProviderConfig } from './actions';

export function DeactivateButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onClick() {
    startTransition(async () => {
      await deactivateProviderConfig(id);
      router.refresh();
    });
  }

  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={onClick}>
      Deactivate
    </Button>
  );
}
