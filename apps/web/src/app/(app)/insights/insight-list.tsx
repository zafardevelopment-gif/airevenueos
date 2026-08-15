'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Badge, Button, Alert } from '@arvo/ui';
import { reviewInsight } from './actions';

const KIND_LABELS: Record<string, string> = {
  objection_trend: 'Objection trend',
  best_call_time: 'Best call time',
  prompt_suggestion: 'Prompt suggestion',
  lost_reason: 'Lost-deal reason',
  top_performing_response: 'Grounding',
  campaign_recommendation: 'Campaign recommendation',
};

interface Insight {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  confidence: number | null;
  created_at: string;
}

/**
 * Insight review queue.
 *
 * Accept/dismiss are the only actions available — there is no "edit" button
 * because a client cannot change what the AI learned, only record a human's
 * verdict on it (enforced at the database layer by `protect_insight_content`,
 * migration 0016).
 */
export function InsightList({ insights }: { insights: Insight[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  function onReview(id: string, status: 'accepted' | 'dismissed') {
    setError(null);
    setBusyId(id);
    startTransition(async () => {
      const result = await reviewInsight(id, status);
      if (result.ok) router.refresh();
      else setError(result.error.message);
      setBusyId(null);
    });
  }

  if (insights.length === 0) {
    return (
      <p className="m-0 text-[13px] text-[var(--text-tertiary)]">
        No new insights yet. The learning loop runs weekly once you have enough conversation history.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert tone="coral" title="Could not update that insight">
          {error}
        </Alert>
      )}

      {insights.map((insight) => (
        <Card key={insight.id}>
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Badge tone="amber">{KIND_LABELS[insight.kind] ?? insight.kind}</Badge>
                {insight.confidence !== null && (
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    {Math.round(insight.confidence * 100)}% confidence
                  </span>
                )}
              </div>
              <p className="m-0 text-[15px] font-semibold text-[var(--text-primary)]">{insight.title}</p>
              {insight.body && <p className="m-0 text-[13px] text-[var(--text-secondary)]">{insight.body}</p>}
            </div>

            <div className="flex shrink-0 gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={pending && busyId === insight.id}
                onClick={() => onReview(insight.id, 'dismissed')}
              >
                Dismiss
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={pending && busyId === insight.id}
                onClick={() => onReview(insight.id, 'accepted')}
              >
                Accept
              </Button>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
