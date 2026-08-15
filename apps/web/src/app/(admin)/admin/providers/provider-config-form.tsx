'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert } from '@arvo/ui';
import { upsertProviderConfig } from './actions';

const CATEGORIES = ['llm', 'embedding', 'stt', 'tts', 'telephony', 'whatsapp', 'email', 'payments'] as const;

export function ProviderConfigForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await upsertProviderConfig(formData);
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
        <SelectField
          label="Category"
          name="category"
          required
          defaultValue="llm"
          options={CATEGORIES.map((c) => ({ value: c, label: c }))}
        />
        <Field label="Provider" name="provider" required placeholder="openrouter" />
        <Field label="Model (optional)" name="model" placeholder="gpt-4o-mini" />
        <Field label="Priority" name="priority" type="number" defaultValue={0} />
        <Field label="API key (optional, stored in vault)" name="apiKey" type="password" />
      </div>
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          Save
        </Button>
      </div>
    </form>
  );
}
