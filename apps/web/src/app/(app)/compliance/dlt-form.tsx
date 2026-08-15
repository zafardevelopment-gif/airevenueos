'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert } from '@arvo/ui';
import { submitDltRegistration } from './actions';

const OPERATORS = [
  { value: '', label: 'Select your operator' },
  { value: 'jio', label: 'Reliance Jio' },
  { value: 'airtel', label: 'Airtel' },
  { value: 'vi', label: 'Vi (Vodafone Idea)' },
  { value: 'bsnl', label: 'BSNL' },
];

export function DltForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [done, setDone] = useState(false);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await submitDltRegistration(formData);
      if (result.ok) {
        setDone(true);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  if (done) {
    return (
      <Alert tone="teal" title="Submitted">
        We'll show the approval here once your operator confirms it — usually 1–2
        business days.
      </Alert>
    );
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-3" noValidate>
      {error && !error.field && (
        <Alert tone="coral" title="Could not submit">
          {error.message}
        </Alert>
      )}
      <Field
        label="Entity ID"
        name="entityId"
        required
        placeholder="From your DLT portal registration"
        {...(error?.field === 'entityId' ? { error: error.message } : {})}
      />
      <SelectField
        label="Operator"
        name="operator"
        required
        defaultValue=""
        options={OPERATORS}
        {...(error?.field === 'operator' ? { error: error.message } : {})}
      />
      <div>
        <Button type="submit" variant="primary" size="sm" loading={pending}>
          Save
        </Button>
      </div>
    </form>
  );
}
