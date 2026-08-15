'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, SelectField, Alert } from '@arvo/ui';
import { ALL_INDUSTRIES, PILOT_INDUSTRIES } from '@arvo/config';
import { provisionWorkspace } from '../../actions';

/**
 * Recovery path for a confirmed account with no workspace.
 *
 * Reached when `requireSession` finds a user whose JWT carries no `tenant_id`
 * — provisioning failed, or signup metadata was lost. Without this page such a
 * user is stuck: every RLS policy denies them and the app renders nothing.
 */
export default function CreateWorkspacePage() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await provisionWorkspace(formData);
      if (result.ok) {
        router.push('/onboarding/1');
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  const industryOptions = [
    { value: '', label: 'Select your industry' },
    ...PILOT_INDUSTRIES.map((i) => ({ value: i.value, label: i.label })),
    ...ALL_INDUSTRIES.filter(
      (i) => !PILOT_INDUSTRIES.some((p) => p.value === i.value),
    ).map((i) => ({ value: i.value, label: i.label })),
  ];

  return (
    <>
      <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
        One last step
      </h1>
      <p className="mb-8 mt-2 text-[15px] text-[var(--text-secondary)]">
        Your email is confirmed. Tell us about your company and we will set up
        your workspace.
      </p>

      {error && !error.field && (
        <div className="mb-5">
          <Alert tone="coral" title="Could not create your workspace">
            {error.message}
          </Alert>
        </div>
      )}

      <form action={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field
          label="Company name"
          name="companyName"
          autoComplete="organization"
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
        <Field
          label="Your name"
          name="fullName"
          autoComplete="name"
          placeholder="Priya Menon"
          {...(error?.field === 'fullName' ? { error: error.message } : {})}
        />
        <Button type="submit" variant="primary" size="lg" loading={pending} fullWidth>
          Create workspace
        </Button>
      </form>
    </>
  );
}
