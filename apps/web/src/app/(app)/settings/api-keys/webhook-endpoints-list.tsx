'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Badge, Field, Button, Alert } from '@arvo/ui';
import { createWebhookEndpoint, deactivateWebhookEndpoint } from './actions';

interface WebhookEndpoint {
  id: string;
  url: string;
  events: string[];
  is_active: boolean;
  failure_count: number;
  last_success_at: string | null;
  last_failure_at: string | null;
}

export function WebhookEndpointsList({
  endpoints,
  availableEvents,
}: {
  endpoints: WebhookEndpoint[];
  availableEvents: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<string[]>([availableEvents[0] ?? '']);

  function onCreate(formData: FormData) {
    setError(null);
    for (const event of events) formData.append('events', event);

    startTransition(async () => {
      const result = await createWebhookEndpoint(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  function onDeactivate(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await deactivateWebhookEndpoint(id);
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

      {endpoints.filter((e) => e.is_active).length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {endpoints
            .filter((e) => e.is_active)
            .map((endpoint) => (
              <li key={endpoint.id}>
                <Card>
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="m-0 truncate font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-primary)]">
                        {endpoint.url}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {endpoint.events.map((e) => (
                          <Badge key={e} tone="steel">
                            {e}
                          </Badge>
                        ))}
                      </div>
                      {endpoint.failure_count > 0 && (
                        <p className="m-0 mt-1 text-[11px] text-[var(--ember-coral)]">
                          {endpoint.failure_count} recent failure{endpoint.failure_count === 1 ? '' : 's'}
                        </p>
                      )}
                    </div>
                    <Button variant="ghost" size="sm" disabled={pending} onClick={() => onDeactivate(endpoint.id)}>
                      Deactivate
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
        </ul>
      )}

      <form action={onCreate} className="flex flex-col gap-3 rounded-lg border p-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <Field label="Endpoint URL" name="url" type="url" required placeholder="https://example.com/webhooks/arvo" />
        <div className="flex flex-wrap gap-3">
          {availableEvents.map((event) => (
            <label key={event} className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={events.includes(event)}
                onChange={() =>
                  setEvents((prev) => (prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]))
                }
              />
              {event}
            </label>
          ))}
        </div>
        <div>
          <Button type="submit" variant="primary" size="sm" loading={pending}>
            Add endpoint
          </Button>
        </div>
      </form>
    </div>
  );
}
