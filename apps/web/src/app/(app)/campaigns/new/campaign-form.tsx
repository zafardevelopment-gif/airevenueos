'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Field, SelectField, Button, Alert } from '@arvo/ui';
import { createCampaign } from '../actions';

const DAYS = [
  { value: 'mon', label: 'Mon' },
  { value: 'tue', label: 'Tue' },
  { value: 'wed', label: 'Wed' },
  { value: 'thu', label: 'Thu' },
  { value: 'fri', label: 'Fri' },
  { value: 'sat', label: 'Sat' },
  { value: 'sun', label: 'Sun' },
] as const;

const STATUS_OPTIONS = ['new', 'contacted', 'qualified', 'demo_scheduled', 'negotiating'];

interface Employee {
  id: string;
  name: string;
  channels: string[];
}

export function CampaignForm({
  employees,
  products,
}: {
  employees: Employee[];
  products: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [days, setDays] = useState<string[]>(['mon', 'tue', 'wed', 'thu', 'fri']);
  const [statusFilter, setStatusFilter] = useState<string[]>(['new']);
  const [channel, setChannel] = useState('whatsapp');

  function toggle(list: string[], setList: (v: string[]) => void, value: string) {
    setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  }

  function onSubmit(formData: FormData) {
    setError(null);
    for (const day of days) formData.append('days', day);
    for (const status of statusFilter) formData.append('statusFilter', status);

    startTransition(async () => {
      const result = await createCampaign(formData);
      if (result.ok) {
        router.push(`/campaigns/${result.value.id}` as Parameters<typeof router.push>[0]);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  const eligibleEmployees = employees.filter((e) => e.channels.includes(channel));

  return (
    <form action={onSubmit} className="flex flex-col gap-4" noValidate>
      {error && !error.field && (
        <Alert tone="coral" title="Could not create campaign">
          {error.message}
        </Alert>
      )}

      <Card>
        <div className="flex flex-col gap-4">
          <Field
            label="Campaign name"
            name="name"
            required
            placeholder="Follow up on new website enquiries"
            {...(error?.field === 'name' ? { error: error.message } : {})}
          />

          <SelectField
            label="Channel"
            name="channel"
            required
            value={channel}
            onChange={(e) => setChannel(e.target.value)}
            options={[
              { value: 'whatsapp', label: 'WhatsApp' },
              { value: 'email', label: 'Email' },
              { value: 'voice', label: 'Voice calls' },
            ]}
          />

          <SelectField
            label="AI employee"
            name="employeeId"
            required
            defaultValue=""
            options={[
              { value: '', label: eligibleEmployees.length ? 'Choose an employee' : 'No employees handle this channel yet' },
              ...eligibleEmployees.map((e) => ({ value: e.id, label: e.name })),
            ]}
            {...(error?.field === 'employeeId' ? { error: error.message } : {})}
          />

          {products.length > 0 && (
            <SelectField
              label="Product (optional)"
              name="productId"
              defaultValue=""
              options={[{ value: '', label: 'Not specific to one product' }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
            />
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="When to run" />
        <div className="mb-4 flex flex-wrap gap-2">
          {DAYS.map((d) => (
            <label
              key={d.value}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px]"
              style={{
                borderColor: days.includes(d.value) ? 'var(--signal-amber)' : 'var(--border-hairline)',
                background: days.includes(d.value) ? 'var(--amber-tint)' : 'transparent',
              }}
            >
              <input
                type="checkbox"
                checked={days.includes(d.value)}
                onChange={() => toggle(days, setDays, d.value)}
                className="sr-only"
              />
              {d.label}
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start time" name="startTime" type="time" defaultValue="09:00" required />
          <Field label="End time" name="endTime" type="time" defaultValue="19:00" required />
        </div>
        <div className="mt-3">
          <Field
            label="Daily limit (optional)"
            name="dailyLimit"
            type="number"
            min={1}
            placeholder="No limit"
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Which leads" />
        <p className="m-0 mb-3 text-[13px] text-[var(--text-secondary)]">
          Only leads matching this will be added when you start the campaign.
        </p>
        <div className="flex flex-wrap gap-2">
          {STATUS_OPTIONS.map((status) => (
            <label
              key={status}
              className="flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] capitalize"
              style={{
                borderColor: statusFilter.includes(status) ? 'var(--signal-amber)' : 'var(--border-hairline)',
                background: statusFilter.includes(status) ? 'var(--amber-tint)' : 'transparent',
              }}
            >
              <input
                type="checkbox"
                checked={statusFilter.includes(status)}
                onChange={() => toggle(statusFilter, setStatusFilter, status)}
                className="sr-only"
              />
              {status.replace('_', ' ')}
            </label>
          ))}
        </div>
        <div className="mt-3">
          <Field
            label="Minimum intent score (optional)"
            name="minIntentScore"
            type="number"
            min={0}
            max={100}
            placeholder="Any"
          />
        </div>
      </Card>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          Create campaign
        </Button>
        <Button variant="ghost" type="button" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
