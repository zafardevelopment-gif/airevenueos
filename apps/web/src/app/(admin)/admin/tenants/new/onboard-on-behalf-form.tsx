'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Field, SelectField, Button, Alert } from '@arvo/ui';
import { ALL_INDUSTRIES, PILOT_INDUSTRIES } from '@arvo/config';
import { provisionTenantOnBehalfOf } from './actions';

export function OnboardOnBehalfForm({ plans }: { plans: { slug: string; name: string }[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  const industryOptions = [
    { value: '', label: 'Select an industry' },
    ...PILOT_INDUSTRIES.map((i) => ({ value: i.value, label: i.label })),
    ...ALL_INDUSTRIES.filter((i) => !PILOT_INDUSTRIES.some((p) => p.value === i.value)).map((i) => ({
      value: i.value,
      label: i.label,
    })),
  ];

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await provisionTenantOnBehalfOf(formData);
      if (result.ok) {
        router.push(`/admin/tenants/${result.value.tenantId}` as Parameters<typeof router.push>[0]);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-4" noValidate>
      {error && !error.field && (
        <Alert tone="coral" title="Could not create workspace">
          {error.message}
        </Alert>
      )}

      <Card>
        <div className="flex flex-col gap-4">
          <Field
            label="Customer email"
            name="email"
            type="email"
            required
            placeholder="owner@customer.com"
            hint="They'll receive an email to set their password."
            {...(error?.field === 'email' ? { error: error.message } : {})}
          />
          <Field
            label="Their name"
            name="fullName"
            required
            placeholder="Priya Menon"
            {...(error?.field === 'fullName' ? { error: error.message } : {})}
          />
          <Field
            label="Company name"
            name="companyName"
            required
            placeholder="Acme Realty"
            {...(error?.field === 'companyName' ? { error: error.message } : {})}
          />
          <SelectField
            label="Industry"
            name="industry"
            required
            defaultValue=""
            options={industryOptions}
            {...(error?.field === 'industry' ? { error: error.message } : {})}
          />
          {plans.length > 0 && (
            <SelectField
              label="Plan (optional)"
              name="planSlug"
              defaultValue=""
              options={[{ value: '', label: 'No plan yet' }, ...plans.map((p) => ({ value: p.slug, label: p.name }))]}
            />
          )}
        </div>
      </Card>

      <div>
        <Button type="submit" variant="primary" loading={pending}>
          Create workspace and send invite
        </Button>
      </div>
    </form>
  );
}
