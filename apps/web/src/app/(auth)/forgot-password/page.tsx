'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Button, Field, Alert } from '@arvo/ui';
import { requestPasswordReset } from '../actions';

export default function ForgotPasswordPage() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await requestPasswordReset(formData);
      if (result.ok) setSent(true);
      else setError(result.error.message);
    });
  }

  if (sent) {
    return (
      <>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Check your email
        </h1>
        {/*
          Worded so it reveals nothing about whether the account exists —
          the same enumeration concern the action itself is written around.
        */}
        <p className="mb-6 mt-2 text-[15px] leading-[23px] text-[var(--text-secondary)]">
          If that address has an account, a reset link is on its way. The link expires in
          one hour.
        </p>
        <Alert tone="steel" title="Didn't get it?">
          Check your spam folder, or try again in a few minutes.
        </Alert>
        <p className="mt-8 text-center text-[14px] text-[var(--text-secondary)]">
          <Link
            href="/login"
            className="font-medium text-[var(--signal-amber)] no-underline hover:underline"
          >
            Back to sign in
          </Link>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
        Reset your password
      </h1>
      <p className="mb-8 mt-2 text-[15px] text-[var(--text-secondary)]">
        Enter your email and we will send you a link to set a new one.
      </p>

      {error && (
        <div className="mb-5">
          <Alert tone="coral" title="Could not send the link">
            {error}
          </Alert>
        </div>
      )}

      <form action={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@company.com"
        />
        <Button type="submit" variant="primary" size="lg" loading={pending} fullWidth>
          Send reset link
        </Button>
      </form>

      <p className="mt-8 text-center text-[14px] text-[var(--text-secondary)]">
        <Link
          href="/login"
          className="font-medium text-[var(--signal-amber)] no-underline hover:underline"
        >
          Back to sign in
        </Link>
      </p>
    </>
  );
}
