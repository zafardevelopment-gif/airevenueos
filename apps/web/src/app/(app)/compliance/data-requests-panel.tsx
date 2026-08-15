'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert, Badge } from '@arvo/ui';
import { createDataRequest, getExportDownloadUrl } from './actions';

interface DataRequest {
  id: string;
  subject_type: string;
  kind: string;
  status: string;
  created_at: string;
  completed_at: string | null;
}

export function DataRequestsPanel({
  requests,
  canManage,
}: {
  requests: DataRequest[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createDataRequest(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  function onDownload(requestId: string) {
    startTransition(async () => {
      const result = await getExportDownloadUrl(requestId);
      if (result.ok) {
        window.open(result.value.url, '_blank', 'noopener,noreferrer');
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not complete that">
          {error}
        </Alert>
      )}

      {canManage && (
        <form action={onSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field
              label="Lead ID"
              name="subjectId"
              required
              placeholder="Paste the lead's ID from their profile page"
            />
          </div>
          <input type="hidden" name="subjectType" value="lead" />
          <SelectField
            label="Request"
            name="kind"
            defaultValue="export"
            options={[
              { value: 'export', label: 'Export their data' },
              { value: 'delete', label: 'Delete their data' },
            ]}
          />
          <Button type="submit" variant="secondary" size="sm" loading={pending}>
            File request
          </Button>
        </form>
      )}

      {requests.length === 0 ? (
        <p className="m-0 text-[13px] text-[var(--text-tertiary)]">No requests filed yet.</p>
      ) : (
        <ul className="m-0 list-none p-0">
          {requests.map((request) => (
            <li
              key={request.id}
              className="flex flex-wrap items-center gap-2 border-b py-2.5 text-[13px] last:border-0"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <Badge tone="steel">{request.kind}</Badge>
              <span className="text-[var(--text-secondary)]">{request.subject_type}</span>
              <StatusBadge status={request.status} />
              <span className="font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
                {new Date(request.created_at).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                })}
              </span>
              {request.kind === 'export' && request.status === 'completed' && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={pending}
                  onClick={() => onDownload(request.id)}
                >
                  Download
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === 'completed' ? 'teal' : status === 'failed' ? 'coral' : 'amber';
  return <Badge tone={tone}>{status}</Badge>;
}
