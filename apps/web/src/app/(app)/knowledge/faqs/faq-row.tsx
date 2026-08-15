'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Badge } from '@arvo/ui';
import { approveFaq, updateFaq, deleteFaq } from './actions';

interface Faq {
  id: string;
  question: string;
  answer: string;
  is_approved: boolean;
  source: string;
}

/**
 * A single FAQ, inline-editable.
 *
 * Editing and approving are one flow rather than two screens: a reviewer who
 * has to navigate away to fix a wording problem usually approves it as-is
 * instead, which defeats the point of review.
 */
export function FaqRow({ faq, canEdit }: { faq: Faq; canEdit: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [question, setQuestion] = useState(faq.question);
  const [answer, setAnswer] = useState(faq.answer);
  const [error, setError] = useState<string | null>(null);

  const dirty = question !== faq.question || answer !== faq.answer;

  function run(action: () => Promise<{ ok: boolean; error?: { message: string } }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        setEditing(false);
        router.refresh();
      } else {
        setError(result.error?.message ?? 'Something went wrong.');
      }
    });
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        {editing ? (
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            aria-label="Question"
            className="flex-1 rounded-md border px-3 py-2 text-[15px] font-semibold text-[var(--text-primary)] outline-none"
            style={{
              background: 'var(--surface-2)',
              borderColor: 'var(--border-hairline)',
            }}
          />
        ) : (
          <h3 className="m-0 flex-1 text-[15px] font-semibold text-[var(--text-primary)]">
            {faq.question}
          </h3>
        )}

        {faq.source === 'ai_generated' && !faq.is_approved && (
          <Badge tone="amber">AI wrote this</Badge>
        )}
        {faq.is_approved && <Badge tone="teal">Approved</Badge>}
      </div>

      {editing ? (
        <textarea
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={4}
          aria-label="Answer"
          className="mt-3 w-full resize-y rounded-md border px-3 py-2 text-[14px] leading-[21px] text-[var(--text-primary)] outline-none"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
        />
      ) : (
        <p className="m-0 mt-2 whitespace-pre-wrap text-[14px] leading-[21px] text-[var(--text-secondary)]">
          {faq.answer}
        </p>
      )}

      {error && <p className="m-0 mt-2 text-[13px] text-[var(--ember-coral)]">{error}</p>}

      {canEdit && (
        <div className="mt-4 flex flex-wrap gap-2">
          {editing ? (
            <>
              <Button
                variant="primary"
                size="sm"
                loading={pending}
                onClick={() => run(() => updateFaq(faq.id, question, answer))}
              >
                Save
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setQuestion(faq.question);
                  setAnswer(faq.answer);
                  setEditing(false);
                  setError(null);
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              {!faq.is_approved && (
                <Button
                  variant="primary"
                  size="sm"
                  loading={pending}
                  onClick={() => run(() => approveFaq(faq.id))}
                >
                  Approve
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                Edit
              </Button>
              <Button
                variant="danger"
                size="sm"
                loading={pending}
                onClick={() => run(() => deleteFaq(faq.id))}
              >
                Remove
              </Button>
            </>
          )}

          {dirty && !editing && (
            <span className="self-center text-[12px] text-[var(--signal-amber)]">
              Unsaved changes
            </span>
          )}
        </div>
      )}
    </Card>
  );
}
