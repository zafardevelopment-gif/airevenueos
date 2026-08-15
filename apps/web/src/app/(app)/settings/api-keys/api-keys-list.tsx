'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Badge, Field, Button, Alert } from '@arvo/ui';
import { createApiKey, revokeApiKey } from './actions';

interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function ApiKeysList({ keys }: { keys: ApiKey[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [scopes, setScopes] = useState<string[]>(['read']);

  function onCreate(formData: FormData) {
    setError(null);
    for (const scope of scopes) formData.append('scopes', scope);

    startTransition(async () => {
      const result = await createApiKey(formData);
      if (result.ok) {
        setNewKey(result.value.rawKey);
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  function onRevoke(keyId: string) {
    setError(null);
    startTransition(async () => {
      const result = await revokeApiKey(keyId);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Something went wrong">
          {error}
        </Alert>
      )}

      {newKey && (
        <Alert tone="amber" title="Copy this key now — it will not be shown again">
          <code className="block break-all rounded bg-black/20 px-2 py-1 font-[family-name:var(--font-plex-mono)] text-[12px]">
            {newKey}
          </code>
        </Alert>
      )}

      {keys.filter((k) => !k.revoked_at).length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {keys
            .filter((k) => !k.revoked_at)
            .map((key) => (
              <li key={key.id}>
                <Card>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="m-0 text-[13px] font-semibold text-[var(--text-primary)]">{key.name}</p>
                      <p className="m-0 mt-0.5 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                        {key.key_prefix}…
                      </p>
                      <p className="m-0 mt-0.5 text-[11px] text-[var(--text-tertiary)]">
                        {key.last_used_at ? `Last used ${new Date(key.last_used_at).toLocaleDateString('en-IN')}` : 'Never used'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {key.scopes.map((s) => (
                        <Badge key={s} tone="steel">
                          {s}
                        </Badge>
                      ))}
                      <Button variant="ghost" size="sm" disabled={pending} onClick={() => onRevoke(key.id)}>
                        Revoke
                      </Button>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
        </ul>
      )}

      <form action={onCreate} className="flex flex-col gap-3 rounded-lg border p-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <Field label="Key name" name="name" required placeholder="CI deploy key" />
        <div className="flex gap-3">
          {(['read', 'write'] as const).map((scope) => (
            <label key={scope} className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={scopes.includes(scope)}
                onChange={() =>
                  setScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]))
                }
              />
              {scope}
            </label>
          ))}
        </div>
        <div>
          <Button type="submit" variant="primary" size="sm" loading={pending}>
            Create key
          </Button>
        </div>
      </form>
    </div>
  );
}
