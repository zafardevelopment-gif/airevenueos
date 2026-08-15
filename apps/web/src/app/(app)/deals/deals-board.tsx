'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, Alert } from '@arvo/ui';
import { moveDealStage } from './actions';

const STAGES = [
  { value: 'discovery', label: 'Discovery' },
  { value: 'proposal', label: 'Proposal' },
  { value: 'negotiation', label: 'Negotiation' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
] as const;

interface Deal {
  id: string;
  title: string;
  stage: string;
  value: number | null;
  currency: string | null;
  lead_id: string | null;
  leadName: string | null;
}

/**
 * Kanban board with keyboard-operable stage moves.
 *
 * Per the design system's accessibility commitments, this is not drag-only —
 * each card exposes a "Move to" select as the actual mechanism, which is both
 * keyboard-operable and works identically for a screen reader user. Visual
 * drag-and-drop would be an enhancement layered on top, not implemented here
 * since the select alone is a complete, accessible interaction.
 */
export function DealsBoard({ deals }: { deals: Deal[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onMove(dealId: string, stage: string) {
    setError(null);
    startTransition(async () => {
      const result = await moveDealStage(dealId, stage);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not move that deal">
          {error}
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {STAGES.map((stage) => {
          const stageDeals = deals.filter((d) => d.stage === stage.value);
          const total = stageDeals.reduce((sum, d) => sum + (d.value ?? 0), 0);

          return (
            <div key={stage.value} className="flex flex-col gap-3">
              <div>
                <h2 className="m-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
                  {stage.label} ({stageDeals.length})
                </h2>
                {total > 0 && (
                  <p className="tabular m-0 mt-0.5 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-secondary)]">
                    {stageDeals[0]?.currency ?? 'INR'} {total.toLocaleString('en-IN')}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {stageDeals.map((deal) => (
                  <Card key={deal.id}>
                    <p className="m-0 truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {deal.title}
                    </p>
                    {deal.leadName && (
                      <Link
                        href={`/leads/${deal.lead_id}`}
                        className="text-[12px] text-[var(--text-tertiary)] no-underline hover:text-[var(--signal-amber)]"
                      >
                        {deal.leadName}
                      </Link>
                    )}
                    {deal.value !== null && (
                      <p className="tabular m-0 mt-1 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-secondary)]">
                        {deal.currency ?? 'INR'} {deal.value.toLocaleString('en-IN')}
                      </p>
                    )}

                    <label className="mt-2 flex flex-col gap-1">
                      <span className="sr-only">Move {deal.title} to a different stage</span>
                      <select
                        value={deal.stage}
                        disabled={pending}
                        onChange={(e) => onMove(deal.id, e.target.value)}
                        className="h-8 rounded-md border px-2 text-[12px] text-[var(--text-primary)] outline-none"
                        style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
                      >
                        {STAGES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </Card>
                ))}
                {stageDeals.length === 0 && (
                  <p className="m-0 text-[12px] text-[var(--text-tertiary)]">Nothing here.</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
