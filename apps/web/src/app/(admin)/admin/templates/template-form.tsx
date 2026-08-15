'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, Button, Alert } from '@arvo/ui';
import { ALL_INDUSTRIES } from '@arvo/config';
import { upsertPromptTemplate } from './actions';

export function TemplateForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await upsertPromptTemplate(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not save">
          {error}
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Template name" name="name" required placeholder="Real estate — warm follow-up" />
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">Industry</span>
          <select
            name="industry"
            required
            className="h-10 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none"
            style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
          >
            {ALL_INDUSTRIES.map((i) => (
              <option key={i.value} value={i.value}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Field label="Greeting (optional)" name="greeting" placeholder="Hi! Thanks for your interest in..." />
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-[var(--text-secondary)]">System prompt</span>
        <textarea
          name="systemPrompt"
          required
          rows={6}
          className="rounded-md border px-3 py-2 text-[14px] text-[var(--text-primary)] outline-none"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
        />
      </label>
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          Save template
        </Button>
      </div>
    </form>
  );
}
