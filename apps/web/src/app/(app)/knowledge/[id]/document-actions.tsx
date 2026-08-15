'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Alert } from '@arvo/ui';
import { deleteDocument } from '../actions';

/**
 * Destructive action with a confirm step.
 *
 * Removing a document changes what the AI can answer, so the confirmation
 * names the document rather than asking a generic "are you sure?" — the
 * generic version gets clicked through without reading.
 */
export function DocumentActions({
  documentId,
  title,
}: {
  documentId: string;
  title: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onDelete() {
    setError(null);
    startTransition(async () => {
      const result = await deleteDocument(documentId);
      if (result.ok) {
        router.push('/knowledge');
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  if (!confirming) {
    return (
      <>
        {error && (
          <div className="mb-3">
            <Alert tone="coral" title="Could not remove">
              {error}
            </Alert>
          </div>
        )}
        <Button variant="danger" size="sm" onClick={() => setConfirming(true)}>
          Remove document
        </Button>
      </>
    );
  }

  return (
    <div
      className="rounded-md border p-4"
      style={{ background: 'var(--coral-tint)', borderColor: 'var(--coral-tint-border)' }}
    >
      <p className="m-0 text-[14px] text-[var(--text-primary)]">
        Remove <strong>{title}</strong>?
      </p>
      <p className="m-0 mt-1 text-[13px] text-[var(--text-secondary)]">
        Your AI will stop using it straight away. Past conversations keep their
        record of what it said.
      </p>
      <div className="mt-3 flex gap-2">
        <Button variant="danger" size="sm" loading={pending} onClick={onDelete}>
          Yes, remove it
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
          Keep it
        </Button>
      </div>
    </div>
  );
}
