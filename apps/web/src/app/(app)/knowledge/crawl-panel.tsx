'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Button, Field, Alert, Badge } from '@arvo/ui';
import { startCrawl } from './actions';

interface CrawlJob {
  id: string;
  root_url: string;
  status: string;
  pages_found: number;
  pages_indexed: number;
  error_message: string | null;
  created_at: string;
}

/** Website crawl manager (screen 26). */
export function CrawlPanel({ recentCrawls }: { recentCrawls: CrawlJob[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  const active = recentCrawls.find(
    (c) => c.status === 'queued' || c.status === 'running',
  );

  function onSubmit(formData: FormData) {
    setError(null);
    setStarted(false);

    startTransition(async () => {
      const result = await startCrawl(formData);
      if (result.ok) {
        setStarted(true);
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <Card>
      <CardHeader title="Learn from your website" />

      {error && (
        <div className="mb-3">
          <Alert tone="coral" title="Could not start">
            {error}
          </Alert>
        </div>
      )}

      {started && !error && (
        <div className="mb-3">
          <Alert tone="teal" title="Crawl started">
            We are reading your site now. Pages appear in the list below as they
            finish.
          </Alert>
        </div>
      )}

      {active ? (
        <div
          className="rounded-md border p-4"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="truncate font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-primary)]">
              {active.root_url}
            </span>
            <Badge tone="amber">{active.status === 'queued' ? 'Queued' : 'Reading'}</Badge>
          </div>
          <p className="tabular m-0 mt-2 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-secondary)]">
            {active.pages_indexed} of {active.pages_found || '?'} pages indexed
          </p>
        </div>
      ) : (
        <form action={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field
            label="Website address"
            name="rootUrl"
            type="url"
            required
            placeholder="yourcompany.com"
            hint="We read your public pages and respect robots.txt."
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Pages to read"
              name="maxPages"
              type="number"
              defaultValue="50"
              min={1}
              max={500}
            />
            <Field
              label="How deep"
              name="maxDepth"
              type="number"
              defaultValue="3"
              min={1}
              max={6}
              hint="Links to follow from the homepage."
            />
          </div>
          <div>
            <Button type="submit" variant="primary" size="sm" loading={pending}>
              Start reading
            </Button>
          </div>
        </form>
      )}

      {recentCrawls.filter((c) => c.id !== active?.id).length > 0 && (
        <div className="mt-4">
          <p className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
            Previous crawls
          </p>
          <ul className="m-0 list-none p-0">
            {recentCrawls
              .filter((c) => c.id !== active?.id)
              .slice(0, 3)
              .map((crawl) => (
                <li
                  key={crawl.id}
                  className="flex items-center justify-between gap-3 border-b py-2 last:border-0"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <span className="min-w-0 flex-1 truncate font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                    {crawl.root_url}
                  </span>
                  <span className="tabular font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-secondary)]">
                    {crawl.pages_indexed} pages
                  </span>
                  <Badge tone={crawl.status === 'completed' ? 'teal' : 'coral'}>
                    {crawl.status}
                  </Badge>
                </li>
              ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
