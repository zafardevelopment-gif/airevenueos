'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert } from '@arvo/ui';
import { createAnnouncement } from './actions';

export function AnnouncementForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createAnnouncement(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not publish">
          {error}
        </Alert>
      )}
      <Field label="Title" name="title" required placeholder="Scheduled maintenance this weekend" />
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-[var(--text-secondary)]">Body</span>
        <textarea
          name="body"
          required
          rows={4}
          className="rounded-md border px-3 py-2 text-[14px] text-[var(--text-primary)] outline-none"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SelectField
          label="Severity"
          name="severity"
          required
          defaultValue="info"
          options={[
            { value: 'info', label: 'Info' },
            { value: 'warning', label: 'Warning' },
            { value: 'critical', label: 'Critical' },
          ]}
        />
        <Field label="Starts (optional)" name="startsAt" type="datetime-local" />
        <Field label="Ends (optional)" name="endsAt" type="datetime-local" />
      </div>
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          Publish
        </Button>
      </div>
    </form>
  );
}
