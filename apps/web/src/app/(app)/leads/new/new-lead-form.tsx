'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Field, SelectField, Alert } from '@arvo/ui';
import { createLead } from '../actions';

const CONSENT_BASIS_OPTIONS = [
  { value: 'explicit_optin', label: 'They opted in directly (form, WhatsApp opt-in)' },
  { value: 'contract', label: 'Existing customer or contract' },
  { value: 'imported_declared', label: 'Imported from another system with consent already recorded' },
  { value: 'legitimate_interest', label: 'Legitimate business interest (B2B enquiry, etc.)' },
] as const;

const CHANNEL_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'voice', label: 'Voice calls' },
] as const;

export function NewLeadForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [channels, setChannels] = useState<string[]>(['whatsapp']);

  function onSubmit(formData: FormData) {
    setError(null);
    for (const channel of channels) formData.append('consentChannels', channel);

    startTransition(async () => {
      const result = await createLead(formData);
      if (result.ok) {
        router.push(`/leads/${result.value.id}` as Parameters<typeof router.push>[0]);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  function toggleChannel(value: string) {
    setChannels((prev) => (prev.includes(value) ? prev.filter((c) => c !== value) : [...prev, value]));
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-4" noValidate>
      {error && !error.field && (
        <Alert tone="coral" title="Could not add this lead">
          {error.message}
        </Alert>
      )}

      <Card>
        <div className="flex flex-col gap-4">
          <Field label="Full name" name="fullName" placeholder="Rohan Sharma" />
          <Field
            label="Phone"
            name="phone"
            type="tel"
            placeholder="+91 98765 43210"
            {...(error?.field === 'phone' ? { error: error.message } : {})}
          />
          <Field
            label="Email"
            name="email"
            type="email"
            placeholder="rohan@example.com"
            {...(error?.field === 'email' ? { error: error.message } : {})}
          />
          <Field label="Company" name="company" />
          <Field label="Source" name="source" placeholder="Website enquiry, referral, event…" />
        </div>
      </Card>

      <Card>
        <SelectField
          label="How did they agree to be contacted?"
          name="consentBasis"
          required
          defaultValue="explicit_optin"
          options={CONSENT_BASIS_OPTIONS}
        />

        <p className="m-0 mb-2 mt-4 text-[13px] font-medium text-[var(--text-secondary)]">
          Which channels did they agree to?
        </p>
        <div className="flex flex-wrap gap-2">
          {CHANNEL_OPTIONS.map((c) => (
            <label
              key={c.value}
              className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px]"
              style={{
                borderColor: channels.includes(c.value)
                  ? 'var(--signal-amber)'
                  : 'var(--border-hairline)',
                background: channels.includes(c.value) ? 'var(--amber-tint)' : 'transparent',
              }}
            >
              <input
                type="checkbox"
                checked={channels.includes(c.value)}
                onChange={() => toggleChannel(c.value)}
                className="sr-only"
              />
              {c.label}
            </label>
          ))}
        </div>
        {error?.field === 'consentChannels' && (
          <p className="m-0 mt-2 text-[12px] text-[var(--ember-coral)]">{error.message}</p>
        )}
      </Card>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          Add lead
        </Button>
        <Button variant="ghost" type="button" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
