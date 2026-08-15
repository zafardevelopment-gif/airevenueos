'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Button, Field, Alert } from '@arvo/ui';
import { saveProduct } from './actions';

export interface ProductFormValues {
  id?: string;
  name: string;
  description: string;
  currency: string;
  refundPolicy: string;
  trialDetails: string;
  signupUrl: string;
  paymentUrl: string;
  demoUrl: string;
  plans: { name: string; price: string; interval: string }[];
  objections: { objection: string; response: string }[];
}

/**
 * Product editor (screen 29).
 *
 * Plans and objections are repeatable rows rather than a JSON textarea. The
 * textarea would be quicker to build, but this content feeds the AI verbatim —
 * a customer who mistypes JSON would get a silent parse failure and an AI that
 * cannot quote its own prices.
 */
export function ProductForm({ initial }: { initial?: ProductFormValues }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);

  const [plans, setPlans] = useState(
    initial?.plans?.length ? initial.plans : [{ name: '', price: '', interval: 'month' }],
  );
  const [objections, setObjections] = useState(
    initial?.objections?.length ? initial.objections : [{ objection: '', response: '' }],
  );

  function onSubmit(formData: FormData) {
    setError(null);

    // Empty rows are dropped rather than validated — a blank row the user
    // never filled in is not an error, it is just unused.
    formData.set(
      'plans',
      JSON.stringify(plans.filter((p) => p.name.trim() && p.price.trim())),
    );
    formData.set(
      'objections',
      JSON.stringify(
        objections.filter((o) => o.objection.trim() && o.response.trim()),
      ),
    );

    startTransition(async () => {
      const result = await saveProduct(formData);
      if (result.ok) {
        router.push('/products');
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
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}

      {error && !error.field && (
        <Alert tone="coral" title="Could not save">
          {error.message}
        </Alert>
      )}

      <Card>
        <CardHeader title="Basics" />
        <div className="flex flex-col gap-4">
          <Field
            label="Product name"
            name="name"
            required
            defaultValue={initial?.name ?? ''}
            placeholder="3BHK Apartment, Powai"
            {...(error?.field === 'name' ? { error: error.message } : {})}
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="description"
              className="text-[13px] font-medium text-[var(--text-secondary)]"
            >
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={4}
              defaultValue={initial?.description ?? ''}
              placeholder="What it is, who it is for, and what makes it worth the price."
              className="resize-y rounded-md border px-3 py-2 text-[14px] leading-[21px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-disabled)]"
              style={{
                background: 'var(--surface-2)',
                borderColor: 'var(--border-hairline)',
              }}
            />
            <p className="m-0 text-[12px] text-[var(--text-tertiary)]">
              Your AI uses this to explain the product. Write it the way you would say it.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Pricing" />
        <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
          Your AI quotes only what you list here. It will never invent a price or
          offer a discount you have not entered.
        </p>

        <div className="flex flex-col gap-3">
          {plans.map((plan, i) => (
            <div key={i} className="grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
              <input
                value={plan.name}
                onChange={(e) => updateRow(setPlans, plans, i, { name: e.target.value })}
                placeholder="Plan name"
                aria-label={`Plan ${i + 1} name`}
                className="h-10 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
              />
              <input
                value={plan.price}
                onChange={(e) => updateRow(setPlans, plans, i, { price: e.target.value })}
                placeholder="5000"
                inputMode="decimal"
                aria-label={`Plan ${i + 1} price`}
                className="tabular h-10 rounded-md border px-3 font-[family-name:var(--font-plex-mono)] text-[14px] text-[var(--text-primary)] outline-none"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
              />
              <select
                value={plan.interval}
                onChange={(e) => updateRow(setPlans, plans, i, { interval: e.target.value })}
                aria-label={`Plan ${i + 1} billing period`}
                className="h-10 rounded-md border px-2 text-[14px] text-[var(--text-primary)] outline-none"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
              >
                <option value="month">per month</option>
                <option value="year">per year</option>
                <option value="once">one-time</option>
              </select>
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => setPlans(plans.filter((_, index) => index !== i))}
                aria-label={`Remove plan ${i + 1}`}
              >
                ✕
              </Button>
            </div>
          ))}
        </div>

        <div className="mt-3">
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => setPlans([...plans, { name: '', price: '', interval: 'month' }])}
          >
            Add a plan
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Currency"
            name="currency"
            maxLength={3}
            defaultValue={initial?.currency ?? 'INR'}
          />
          <Field
            label="Free trial"
            name="trialDetails"
            defaultValue={initial?.trialDetails ?? ''}
            placeholder="14 days, no card needed"
          />
        </div>
      </Card>

      <Card>
        <CardHeader title="Objections you hear" />
        <p className="m-0 mb-4 text-[13px] text-[var(--text-secondary)]">
          What people push back on, and how you answer. Your AI uses your words,
          not generic sales lines.
        </p>

        <div className="flex flex-col gap-4">
          {objections.map((item, i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="flex gap-2">
                <input
                  value={item.objection}
                  onChange={(e) =>
                    updateRow(setObjections, objections, i, { objection: e.target.value })
                  }
                  placeholder="It's too expensive"
                  aria-label={`Objection ${i + 1}`}
                  className="h-10 flex-1 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none"
                  style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setObjections(objections.filter((_, index) => index !== i))}
                  aria-label={`Remove objection ${i + 1}`}
                >
                  ✕
                </Button>
              </div>
              <textarea
                value={item.response}
                onChange={(e) =>
                  updateRow(setObjections, objections, i, { response: e.target.value })
                }
                rows={2}
                placeholder="How you answer it"
                aria-label={`Response ${i + 1}`}
                className="resize-y rounded-md border px-3 py-2 text-[14px] text-[var(--text-primary)] outline-none"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
              />
            </div>
          ))}
        </div>

        <div className="mt-3">
          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => setObjections([...objections, { objection: '', response: '' }])}
          >
            Add an objection
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Links and policy" />
        <div className="flex flex-col gap-4">
          <Field
            label="Sign-up link"
            name="signupUrl"
            type="url"
            defaultValue={initial?.signupUrl ?? ''}
            placeholder="https://yourcompany.com/signup"
          />
          <Field
            label="Payment link"
            name="paymentUrl"
            type="url"
            defaultValue={initial?.paymentUrl ?? ''}
          />
          <Field
            label="Demo booking link"
            name="demoUrl"
            type="url"
            defaultValue={initial?.demoUrl ?? ''}
          />
          <Field
            label="Refund policy"
            name="refundPolicy"
            defaultValue={initial?.refundPolicy ?? ''}
            placeholder="30 day money back guarantee"
          />
        </div>
      </Card>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" loading={pending}>
          {initial?.id ? 'Save changes' : 'Add product'}
        </Button>
        <Button variant="ghost" type="button" onClick={() => router.back()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function updateRow<T>(
  setter: (rows: T[]) => void,
  rows: T[],
  index: number,
  patch: Partial<T>,
): void {
  setter(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
}
