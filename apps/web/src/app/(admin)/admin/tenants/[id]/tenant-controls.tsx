'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Button, Alert } from '@arvo/ui';
import { setTenantStatus, startImpersonation } from '@/app/(admin)/actions';

/**
 * Suspend/activate and impersonation controls.
 *
 * Both require a typed reason before the button enables. That friction is
 * deliberate: these are the actions a customer or regulator is most likely to
 * ask about later, and "no reason recorded" is not an answer. The database
 * enforces the same rule, so this is a better error message rather than the
 * actual guard.
 */
export function TenantControls({
  tenantId,
  tenantName,
  status,
}: {
  tenantId: string;
  tenantName: string;
  status: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusReason, setStatusReason] = useState('');
  const [impersonateReason, setImpersonateReason] = useState('');
  const [writeEnabled, setWriteEnabled] = useState(false);

  const isSuspended = status === 'suspended';
  const nextStatus = isSuspended ? 'active' : 'suspended';

  function onStatusChange() {
    setError(null);
    setNotice(null);

    const formData = new FormData();
    formData.set('tenantId', tenantId);
    formData.set('status', nextStatus);
    formData.set('reason', statusReason);

    startTransition(async () => {
      const result = await setTenantStatus(formData);
      if (result.ok) {
        setStatusReason('');
        setNotice(
          isSuspended
            ? `${tenantName} is active again.`
            : `${tenantName} has been suspended.`,
        );
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  function onImpersonate() {
    setError(null);
    setNotice(null);

    startTransition(async () => {
      const result = await startImpersonation(tenantId, impersonateReason, writeEnabled);
      if (result.ok) {
        setImpersonateReason('');
        setNotice(
          `Session opened and recorded. It expires at ${new Date(
            result.value.expiresAt,
          ).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}.`,
        );
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <Card>
      <CardHeader title="Support actions" />

      {error && (
        <div className="mb-4">
          <Alert tone="coral" title="Could not complete that">
            {error}
          </Alert>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Alert tone="teal" title="Done">
            {notice}
          </Alert>
        </div>
      )}

      {/* Impersonation */}
      <div className="mb-6">
        <h3 className="m-0 text-[13px] font-semibold text-[var(--text-secondary)]">
          View as this customer
        </h3>
        <p className="m-0 mb-3 mt-1 text-[12px] leading-[17px] text-[var(--text-tertiary)]">
          Recorded in the audit log with your reason. The customer can see this
          entry. Sessions end after 15 minutes.
        </p>

        <ReasonInput
          id="impersonate-reason"
          label="Why do you need access?"
          value={impersonateReason}
          onChange={setImpersonateReason}
          placeholder="Debugging a failed WhatsApp send reported in ticket #482"
        />

        <label className="mt-3 flex cursor-pointer items-start gap-2 text-[13px] text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={writeEnabled}
            onChange={(e) => setWriteEnabled(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            Allow changes
            <span className="block text-[12px] text-[var(--text-tertiary)]">
              Leave off unless you need to fix something. Read-only is safer.
            </span>
          </span>
        </label>

        <div className="mt-3">
          <Button
            variant="secondary"
            onClick={onImpersonate}
            loading={pending}
            disabled={impersonateReason.trim().length < 10}
          >
            Start session
          </Button>
        </div>
      </div>

      <hr
        className="my-5 border-0 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      />

      {/* Status */}
      <div>
        <h3 className="m-0 text-[13px] font-semibold text-[var(--text-secondary)]">
          {isSuspended ? 'Reactivate account' : 'Suspend account'}
        </h3>
        <p className="m-0 mb-3 mt-1 text-[12px] leading-[17px] text-[var(--text-tertiary)]">
          {isSuspended
            ? 'The customer regains access immediately.'
            : 'The customer loses access to everything except billing. Campaigns stop.'}
        </p>

        <ReasonInput
          id="status-reason"
          label="Reason"
          value={statusReason}
          onChange={setStatusReason}
          placeholder={
            isSuspended
              ? 'Payment received, reactivating per ticket #501'
              : 'Non-payment after 30 days, per finance escalation'
          }
        />

        <div className="mt-3">
          <Button
            variant={isSuspended ? 'primary' : 'danger'}
            onClick={onStatusChange}
            loading={pending}
            disabled={statusReason.trim().length < 10}
          >
            {isSuspended ? 'Reactivate' : 'Suspend'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ReasonInput({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const remaining = 10 - value.trim().length;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-[var(--text-secondary)]">
        {label}
      </label>
      <textarea
        id={id}
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-describedby={`${id}-hint`}
        className="resize-y rounded-md border px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-disabled)]"
        style={{
          background: 'var(--surface-2)',
          borderColor: 'var(--border-hairline)',
        }}
      />
      <p id={`${id}-hint`} className="m-0 text-[12px] text-[var(--text-tertiary)]">
        {remaining > 0
          ? `${remaining} more character${remaining === 1 ? '' : 's'} needed`
          : 'Saved to the audit log'}
      </p>
    </div>
  );
}
