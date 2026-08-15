'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert } from '@arvo/ui';
import { upsertPlan } from './actions';

export function PlanForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await upsertPlan(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <form action={onSubmit} className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not save plan">
          {error}
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Plan name" name="name" required placeholder="Growth" />
        <Field label="Slug" name="slug" required placeholder="growth" />
        <SelectField
          label="Billing cycle"
          name="billingCycle"
          required
          defaultValue="monthly"
          options={[
            { value: 'monthly', label: 'Monthly' },
            { value: 'annual', label: 'Annual' },
          ]}
        />
        <Field label="Base price (INR)" name="basePrice" type="number" min={0} required />
        <Field label="Price per AI employee" name="pricePerEmployee" type="number" min={0} defaultValue={0} />
        <Field label="Price per call minute" name="pricePerCallMinute" type="number" min={0} step="0.01" defaultValue={0} />
      </div>
      {/*
        Without this, the plan cannot be charged for — checkout has no provider
        plan to attach the mandate to. Create the plan in Razorpay first (with
        matching price and cycle; we do not sync them) and paste its id here.
      */}
      <Field
        label="Razorpay plan ID"
        name="razorpayPlanId"
        placeholder="plan_ABC123XYZ"
        hint="Create a plan in Razorpay with the same price and cycle, then paste its id. Leave blank for a trial-only plan that cannot be billed."
      />
      <div>
        <Button type="submit" variant="primary" loading={pending}>
          Save plan
        </Button>
      </div>
    </form>
  );
}
