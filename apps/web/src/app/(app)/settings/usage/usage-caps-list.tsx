'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Badge, SelectField, Field, Button, Alert } from '@arvo/ui';
import { setUsageCap, removeUsageCap } from './actions';

interface Cap {
  metric: string;
  label: string;
  monthly_limit: number;
  action: string;
  alert_threshold_pct: number;
}

export function UsageCapsList({
  caps,
  metricOptions,
}: {
  caps: Cap[];
  metricOptions: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSave(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await setUsageCap(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  function onRemove(metric: string) {
    setError(null);
    startTransition(async () => {
      const result = await removeUsageCap(metric);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  const usedMetrics = new Set(caps.map((c) => c.metric));
  const availableMetrics = metricOptions.filter((m) => !usedMetrics.has(m.value));

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not save">
          {error}
        </Alert>
      )}

      {caps.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {caps.map((cap) => (
            <li key={cap.metric}>
              <Card>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">{cap.label}</p>
                    <p className="m-0 mt-0.5 text-[12px] text-[var(--text-tertiary)]">
                      Limit {cap.monthly_limit.toLocaleString('en-IN')}/month · alert at {cap.alert_threshold_pct}%
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={cap.action === 'throttle' ? 'coral' : 'steel'}>{cap.action}</Badge>
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => onRemove(cap.metric)}>
                      Remove
                    </Button>
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      {availableMetrics.length > 0 && (
        <form action={onSave} className="flex flex-col gap-3 rounded-lg border p-4" style={{ borderColor: 'var(--border-hairline)' }}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SelectField label="Metric" name="metric" required defaultValue="" options={[{ value: '', label: 'Choose a metric' }, ...availableMetrics]} />
            <Field label="Monthly limit" name="monthlyLimit" type="number" min={1} required />
            <SelectField
              label="When the limit is reached"
              name="action"
              required
              defaultValue="notify"
              options={[
                { value: 'notify', label: 'Just notify me' },
                { value: 'throttle', label: 'Stop usage' },
              ]}
            />
            <Field label="Alert at % of limit" name="alertThresholdPct" type="number" min={1} max={100} defaultValue={80} required />
          </div>
          <div>
            <Button type="submit" variant="primary" size="sm" loading={pending}>
              Add cap
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
