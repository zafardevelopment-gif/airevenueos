'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Alert } from '@arvo/ui';
import { updatePassword } from '../actions';

/**
 * Set a new password.
 *
 * Reached from the emailed recovery link. By the time this renders, the
 * server wrapper (`page.tsx`) has already exchanged the link's `code` for a
 * recovery session — this form only submits the new password. The action
 * re-checks that session server-side, so without a valid exchange this would
 * be an unauthenticated password change.
 */
export function ResetPasswordForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await updatePassword(formData);
      if (result.ok) {
        router.push('/login?reset=1');
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  return (
    <>
      <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
        Set a new password
      </h1>
      <p className="mb-8 mt-2 text-[15px] text-[var(--text-secondary)]">
        Choose something you have not used here before.
      </p>

      {error && !error.field && (
        <div className="mb-5">
          <Alert tone="coral" title="Could not update your password">
            {error.message}
          </Alert>
        </div>
      )}

      <form action={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters."
          {...(error?.field === 'password' ? { error: error.message } : {})}
        />
        <Field
          label="Confirm new password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          {...(error?.field === 'confirm' ? { error: error.message } : {})}
        />
        <Button type="submit" variant="primary" size="lg" loading={pending} fullWidth>
          Update password
        </Button>
      </form>
    </>
  );
}
