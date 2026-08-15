'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Field, SelectField, Button, Alert } from '@arvo/ui';
import { createAbTest } from '../actions';

interface Employee {
  id: string;
  name: string;
}

interface PromptVersion {
  id: string;
  employee_id: string;
  version: number;
  change_note: string | null;
}

export function AbTestForm({
  employees,
  campaigns,
  promptVersions,
}: {
  employees: Employee[];
  campaigns: { id: string; name: string }[];
  promptVersions: PromptVersion[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? '');

  const eligibleVersions = promptVersions.filter((v) => v.employee_id === employeeId);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createAbTest(formData);
      if (result.ok) {
        router.push(`/ab-tests/${result.value.id}` as Parameters<typeof router.push>[0]);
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
        <Alert tone="coral" title="Could not create test">
          {error.message}
        </Alert>
      )}

      <Card>
        <div className="flex flex-col gap-4">
          <Field
            label="Test name"
            name="name"
            required
            placeholder="Shorter greeting vs. current script"
            {...(error?.field === 'name' ? { error: error.message } : {})}
          />

          <SelectField
            label="AI employee"
            name="employeeId"
            required
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            options={[
              { value: '', label: employees.length ? 'Choose an employee' : 'No active employees yet' },
              ...employees.map((e) => ({ value: e.id, label: e.name })),
            ]}
            {...(error?.field === 'employeeId' ? { error: error.message } : {})}
          />

          {campaigns.length > 0 && (
            <SelectField
              label="Campaign (optional)"
              name="campaignId"
              defaultValue=""
              options={[{ value: '', label: 'Across all traffic for this employee' }, ...campaigns.map((c) => ({ value: c.id, label: c.name }))]}
            />
          )}

          <SelectField
            label="Variant A"
            name="variantAVersionId"
            required
            defaultValue=""
            options={[
              { value: '', label: eligibleVersions.length ? 'Choose a version' : 'This employee has no prompt versions yet' },
              ...eligibleVersions.map((v) => ({ value: v.id, label: `v${v.version}${v.change_note ? ` — ${v.change_note}` : ''}` })),
            ]}
            {...(error?.field === 'variantAVersionId' ? { error: error.message } : {})}
          />

          <SelectField
            label="Variant B"
            name="variantBVersionId"
            required
            defaultValue=""
            options={[
              { value: '', label: eligibleVersions.length ? 'Choose a version' : 'This employee has no prompt versions yet' },
              ...eligibleVersions.map((v) => ({ value: v.id, label: `v${v.version}${v.change_note ? ` — ${v.change_note}` : ''}` })),
            ]}
            {...(error?.field === 'variantBVersionId' ? { error: error.message } : {})}
          />
        </div>
      </Card>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          Create test
        </Button>
        <Button variant="ghost" type="button" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
