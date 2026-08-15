'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setNotificationPreference } from './actions';

export function PreferenceRow({
  kind,
  label,
  inApp,
  email,
}: {
  kind: string;
  label: string;
  inApp: boolean;
  email: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function save(nextInApp: boolean, nextEmail: boolean) {
    const formData = new FormData();
    formData.set('kind', kind);
    if (nextInApp) formData.set('inApp', 'on');
    if (nextEmail) formData.set('email', 'on');

    startTransition(async () => {
      await setNotificationPreference(formData);
      router.refresh();
    });
  }

  return (
    <div className="flex items-center justify-between gap-4 border-b py-3 last:border-0" style={{ borderColor: 'var(--border-hairline)' }}>
      <p className="m-0 text-[13px] text-[var(--text-primary)]">{label}</p>
      <div className="flex gap-4 text-[12px] text-[var(--text-secondary)]">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={inApp} disabled={pending} onChange={(e) => save(e.target.checked, email)} />
          In-app
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={email} disabled={pending} onChange={(e) => save(inApp, e.target.checked)} />
          Email
        </label>
      </div>
    </div>
  );
}
