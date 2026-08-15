'use client';

import { useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Button, Field, SelectField, Alert } from '@arvo/ui';
import { ALL_INDUSTRIES, PILOT_INDUSTRIES } from '@arvo/config';
import { signUp } from '../actions';

/**
 * Sign up creates the account and the workspace in one step.
 *
 * Company name and industry are collected here rather than in the onboarding
 * wizard because `provision_tenant` needs them to create the tenant row — and
 * a user who signs up but abandons a separate "create workspace" step ends up
 * with an account that has no tenant, which every RLS policy then denies.
 */
export function SignUpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const planSlug = searchParams.get('plan');
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    // FormDataEntryValue is string | File; only a string is meaningful here.
    const emailEntry = formData.get('email');
    const email = typeof emailEntry === 'string' ? emailEntry : '';

    startTransition(async () => {
      const result = await signUp(formData);
      if (!result.ok) {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
        return;
      }

      if (result.value.needsVerification) {
        setSentTo(email);
      } else {
        router.push('/onboarding/1');
        router.refresh();
      }
    });
  }

  if (sentTo) {
    return (
      <>
        <h1 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[32px] font-semibold leading-[38px] text-[var(--text-primary)]">
          Check your email
        </h1>
        <p className="mb-6 mt-2 text-[15px] leading-[23px] text-[var(--text-secondary)]">
          We sent a confirmation link to{' '}
          <span className="font-[family-name:var(--font-plex-mono)] text-[var(--text-primary)]">
            {sentTo}
          </span>
          . Click it to activate your workspace.
        </p>
        <Alert tone="steel" title="Not seeing it?">
          Check your spam folder. The link is valid for 24 hours.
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

  // Real Estate and Coaching (the pilot industries) surface first — they're
  // where the product was proven first, so likely the best fit for the most
  // visitors — but every industry has been fully supported end-to-end since
  // Phase 10 opened self-serve signup to all of them.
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
        Create your workspace
      </h1>
      <p className="mb-8 mt-2 text-[15px] text-[var(--text-secondary)]">
        Your first AI employee can be working in about 30 minutes.
      </p>

      {planSlug && (
        <p className="m-0 mb-5 text-[13px] text-[var(--text-tertiary)]">
          Starting your free trial on the <span className="text-[var(--text-secondary)]">{planSlug}</span> plan.
        </p>
      )}

      {error && !error.field && (
        <div className="mb-5">
          <Alert tone="coral" title="Could not create your account">
            {error.message}
          </Alert>
        </div>
      )}

      <form action={onSubmit} className="flex flex-col gap-4" noValidate>
        {planSlug && <input type="hidden" name="planSlug" value={planSlug} />}
        <Field
          label="Your name"
          name="fullName"
          autoComplete="name"
          required
          placeholder="Priya Menon"
          {...(error?.field === 'fullName' ? { error: error.message } : {})}
        />

        <Field
          label="Work email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@company.com"
          {...(error?.field === 'email' ? { error: error.message } : {})}
        />

        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint="At least 10 characters. A short phrase works well."
          {...(error?.field === 'password' ? { error: error.message } : {})}
        />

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

        <Button type="submit" variant="primary" size="lg" loading={pending} fullWidth>
          Create workspace
        </Button>

        <p className="m-0 text-center text-[12px] leading-[17px] text-[var(--text-tertiary)]">
          By creating an account you agree to our{' '}
          <Link href="/terms" className="text-[var(--signal-amber)] no-underline hover:underline">
            Terms of Service
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="text-[var(--signal-amber)] no-underline hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
      </form>

      <p className="mt-8 text-center text-[14px] text-[var(--text-secondary)]">
        Already have an account?{' '}
        <Link
          href="/login"
          className="font-medium text-[var(--signal-amber)] no-underline hover:underline"
        >
          Sign in
        </Link>
      </p>
    </>
  );
}
