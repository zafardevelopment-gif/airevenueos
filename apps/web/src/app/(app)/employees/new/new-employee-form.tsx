'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Field, Alert } from '@arvo/ui';
import { createEmployee } from '../actions';

const CHANNEL_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
  { value: 'voice', label: 'Voice calls' },
] as const;

const TONE_OPTIONS = [
  { value: 'consultative', label: 'Consultative' },
  { value: 'friendly', label: 'Friendly' },
  { value: 'professional', label: 'Professional' },
  { value: 'direct', label: 'Direct' },
] as const;

export function NewEmployeeForm({
  products,
  languages,
}: {
  products: { id: string; name: string }[];
  languages: readonly { code: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [selectedChannels, setSelectedChannels] = useState<string[]>(['whatsapp']);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(['en']);

  function onSubmit(formData: FormData) {
    setError(null);

    for (const channel of selectedChannels) formData.append('channels', channel);
    for (const language of selectedLanguages) formData.append('languages', language);

    startTransition(async () => {
      const result = await createEmployee(formData);
      if (result.ok) {
        // The id is a runtime value from the server action, so typedRoutes
        // cannot verify the literal template at compile time.
        router.push(`/employees/${result.value.id}` as Parameters<typeof router.push>[0]);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  function toggle(list: string[], setList: (v: string[]) => void, value: string) {
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-4" noValidate>
      {error && !error.field && (
        <Alert tone="coral" title="Could not create employee">
          {error.message}
        </Alert>
      )}

      <Card>
        <div className="flex flex-col gap-4">
          <Field
            label="Name"
            name="name"
            required
            placeholder="Emma"
            {...(error?.field === 'name' ? { error: error.message } : {})}
          />
          <Field label="Department" name="department" placeholder="Sales" />

          <div className="flex flex-col gap-1.5">
            <label className="text-[13px] font-medium text-[var(--text-secondary)]">Tone</label>
            <select
              name="tone"
              defaultValue="consultative"
              className="h-10 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
            >
              {TONE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      <Card>
        <p className="m-0 mb-3 text-[13px] font-medium text-[var(--text-secondary)]">Channels</p>
        <div className="flex flex-wrap gap-2">
          {CHANNEL_OPTIONS.map((c) => (
            <label
              key={c.value}
              className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px]"
              style={{
                borderColor: selectedChannels.includes(c.value)
                  ? 'var(--signal-amber)'
                  : 'var(--border-hairline)',
                background: selectedChannels.includes(c.value)
                  ? 'var(--amber-tint)'
                  : 'transparent',
              }}
            >
              <input
                type="checkbox"
                checked={selectedChannels.includes(c.value)}
                onChange={() => toggle(selectedChannels, setSelectedChannels, c.value)}
                className="sr-only"
              />
              {c.label}
            </label>
          ))}
        </div>
        {error?.field === 'channels' && (
          <p className="m-0 mt-2 text-[12px] text-[var(--ember-coral)]">{error.message}</p>
        )}
      </Card>

      <Card>
        <p className="m-0 mb-3 text-[13px] font-medium text-[var(--text-secondary)]">Languages</p>
        <div className="flex flex-wrap gap-2">
          {languages.slice(0, 8).map((l) => (
            <label
              key={l.code}
              className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px]"
              style={{
                borderColor: selectedLanguages.includes(l.code)
                  ? 'var(--signal-amber)'
                  : 'var(--border-hairline)',
                background: selectedLanguages.includes(l.code)
                  ? 'var(--amber-tint)'
                  : 'transparent',
              }}
            >
              <input
                type="checkbox"
                checked={selectedLanguages.includes(l.code)}
                onChange={() => toggle(selectedLanguages, setSelectedLanguages, l.code)}
                className="sr-only"
              />
              {l.label}
            </label>
          ))}
        </div>
      </Card>

      {products.length > 0 && (
        <Card>
          <p className="m-0 mb-3 text-[13px] font-medium text-[var(--text-secondary)]">
            Products this employee sells
          </p>
          <div className="flex flex-col gap-2">
            {products.map((p) => (
              <label key={p.id} className="flex cursor-pointer items-center gap-2 text-[14px]">
                <input type="checkbox" name="productIds" value={p.id} />
                {p.name}
              </label>
            ))}
          </div>
        </Card>
      )}

      <div className="flex gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          Create employee
        </Button>
        <Button variant="ghost" type="button" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
