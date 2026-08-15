'use client';

import { useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Button, Field, Alert } from '@arvo/ui';
import { signIn } from '../actions';

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await signIn(formData);
      if (result.ok) {
        // `next` is a runtime value from the query string, so typedRoutes
        // cannot verify it. The action already rejects anything that is not a
        // same-origin relative path, which is the check that actually matters
        // here — an unvalidated redirect would be an open-redirect hole.
        router.push(result.value.next as Parameters<typeof router.push>[0]);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  const justReset = params.get('reset') === '1';
  const justVerified = params.get('verified') === '1';
  // Set by /auth/callback when the confirmation or recovery link itself
  // failed (expired, already used, malformed) — distinct from `error` above,
  // which is a failed sign-in attempt on this form.
  const callbackError = params.get('error');

  return (
    <>
      <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
        Sign in
      </h1>
      <p className="mb-8 mt-2 text-[15px] text-[var(--text-secondary)]">
        Welcome back. Your AI employees are waiting.
      </p>

      {justVerified && (
        <div className="mb-5">
          <Alert tone="teal" title="Email confirmed">
            Sign in to finish setting up your workspace.
          </Alert>
        </div>
      )}

      {justReset && (
        <div className="mb-5">
          <Alert tone="teal" title="Password updated">
            Use your new password to sign in.
          </Alert>
        </div>
      )}

      {callbackError && (
        <div className="mb-5">
          <Alert tone="coral" title="Could not confirm">
            {callbackError}
          </Alert>
        </div>
      )}

      {error && !error.field && (
        <div className="mb-5">
          <Alert tone="coral" title="Could not sign in">
            {error.message}
          </Alert>
        </div>
      )}

      <form action={onSubmit} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="next" value={params.get('next') ?? ''} />

        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@company.com"
          {...(error?.field === 'email' ? { error: error.message } : {})}
        />

        <div>
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            {...(error?.field === 'password' ? { error: error.message } : {})}
          />
          <div className="mt-2 text-right">
            <Link
              href="/forgot-password"
              className="text-[13px] text-[var(--signal-amber)] no-underline hover:underline"
            >
              Forgot your password?
            </Link>
          </div>
        </div>

        <Button type="submit" variant="primary" size="lg" loading={pending} fullWidth>
          Sign in
        </Button>
      </form>

      <p className="mt-8 text-center text-[14px] text-[var(--text-secondary)]">
        New here?{' '}
        <Link
          href="/signup"
          className="font-medium text-[var(--signal-amber)] no-underline hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
