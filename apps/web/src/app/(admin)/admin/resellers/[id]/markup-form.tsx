'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert } from '@arvo/ui';
import { setResellerMarkup } from './actions';

interface Markup {
  markup_type: string;
  markup_value: number;
  brand_name: string | null;
  support_email: string | null;
}

export function MarkupForm({ tenantId, markup }: { tenantId: string; markup: Markup | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await setResellerMarkup(formData);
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
      <input type="hidden" name="tenantId" value={tenantId} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField
          label="Markup type"
          name="markupType"
          required
          defaultValue={markup?.markup_type ?? 'percent'}
          options={[
            { value: 'percent', label: 'Percentage' },
            { value: 'fixed', label: 'Fixed amount' },
          ]}
        />
        <Field label="Markup value" name="markupValue" type="number" min={0} step="0.01" defaultValue={markup?.markup_value ?? 0} required />
        <Field label="Brand name (optional)" name="brandName" defaultValue={markup?.brand_name ?? ''} />
        <Field label="Support email (optional)" name="supportEmail" type="email" defaultValue={markup?.support_email ?? ''} />
      </div>
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          Save
        </Button>
      </div>
    </form>
  );
}
