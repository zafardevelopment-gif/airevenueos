'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { endImpersonation } from '@/app/(admin)/actions';

/**
 * Impersonation banner.
 *
 * Full-width Ember Coral, above everything, on every page. An admin must never
 * be able to forget they are looking at a customer's data — the cost of
 * confusing "my platform" with "their workspace" is a support agent taking a
 * destructive action in the wrong account.
 *
 * Read-only is the default and is stated explicitly, because "I thought I was
 * just looking" is exactly how accidental writes happen.
 */
export function ImpersonationBanner({
  tenantName,
  canWrite,
}: {
  tenantName: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function onExit() {
    startTransition(async () => {
      await endImpersonation();
      router.push('/admin/tenants');
      router.refresh();
    });
  }

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 md:px-6"
      style={{ background: 'var(--ember-coral)', color: 'var(--deep-slate)' }}
    >
      <span className="text-[13px] font-semibold">
        Viewing as {tenantName}
      </span>
      <span className="text-[13px] opacity-80">
        {canWrite
          ? 'You can make changes in this workspace.'
          : 'Read-only — you cannot make changes.'}
      </span>
      <button
        type="button"
        onClick={onExit}
        disabled={pending}
        className="ml-auto cursor-pointer rounded border-0 px-3 py-1 text-[13px] font-semibold disabled:opacity-60"
        style={{ background: 'var(--deep-slate)', color: 'var(--bone)' }}
      >
        {pending ? 'Exiting…' : 'Exit'}
      </button>
    </div>
  );
}
