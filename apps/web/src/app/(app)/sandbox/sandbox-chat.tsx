'use client';

import { useState, useRef, useEffect, useTransition } from 'react';
import { Card, Button, Badge, Alert } from '@arvo/ui';
import { sendSandboxMessage, type SandboxTurn } from './actions';

/**
 * Sandbox conversation.
 *
 * Each AI turn shows whether it was grounded and which sources it used. That
 * annotation is the point of the screen: a fluent answer built on nothing
 * reads exactly like a fluent answer built on the price list, and the customer
 * needs to be able to tell them apart before going live.
 */
export function SandboxChat({
  employees,
}: {
  employees: { id: string; name: string; language: string }[];
}) {
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ?? '');
  const [turns, setTurns] = useState<SandboxTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length, pending]);

  function send() {
    const message = draft.trim();
    if (!message || pending) return;

    setError(null);
    setDraft('');

    const history = turns.map((t) => ({ role: t.role, content: t.content }));
    setTurns((prev) => [...prev, { role: 'customer', content: message }]);

    startTransition(async () => {
      const result = await sendSandboxMessage({ employeeId, message, history });
      if (result.ok) {
        setTurns((prev) => [...prev, result.value]);
      } else {
        setError(result.error.message);
      }
    });
  }

  const groundedCount = turns.filter((t) => t.role === 'ai' && t.grounded).length;
  const aiCount = turns.filter((t) => t.role === 'ai').length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor="employee"
          className="text-[13px] font-medium text-[var(--text-secondary)]"
        >
          Talking to
        </label>
        <select
          id="employee"
          value={employeeId}
          onChange={(e) => {
            setEmployeeId(e.target.value);
            setTurns([]);
          }}
          className="h-9 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
        >
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>

        {aiCount > 0 && (
          <span className="ml-auto text-[13px] text-[var(--text-secondary)]">
            {groundedCount} of {aiCount} answers backed by your knowledge
          </span>
        )}
      </div>

      <Card padded={false}>
        <div
          className="flex max-h-[480px] min-h-[280px] flex-col gap-4 overflow-y-auto p-5"
          role="log"
          aria-live="polite"
          aria-label="Conversation"
        >
          {turns.length === 0 && (
            <p className="m-0 text-[14px] text-[var(--text-tertiary)]">
              Ask something a real customer would ask — what it costs, whether
              there is a discount, how long delivery takes.
            </p>
          )}

          {turns.map((turn, i) => (
            <TurnBubble key={i} turn={turn} />
          ))}

          {pending && (
            <p className="m-0 font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
              thinking…
            </p>
          )}

          <div ref={endRef} />
        </div>

        <div className="border-t p-3" style={{ borderColor: 'var(--border-hairline)' }}>
          {error && (
            <div className="mb-3">
              <Alert tone="coral" title="Could not send">
                {error}
              </Alert>
            </div>
          )}

          <div className="flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Type as if you were the customer…"
              aria-label="Your message"
              className="h-10 flex-1 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-disabled)]"
              style={{
                background: 'var(--surface-2)',
                borderColor: 'var(--border-hairline)',
              }}
            />
            <Button variant="primary" onClick={send} loading={pending} disabled={!draft.trim()}>
              Send
            </Button>
          </div>
        </div>
      </Card>

      <p className="m-0 text-[12px] text-[var(--text-tertiary)]">
        Nothing here reaches a real person. Messages and calls stay in testing
        mode until each channel clears its compliance checklist.
      </p>
    </div>
  );
}

function TurnBubble({ turn }: { turn: SandboxTurn }) {
  if (turn.role === 'customer') {
    return (
      <div
        className="max-w-[85%] self-start rounded-lg px-4 py-2.5"
        style={{ background: 'var(--surface-3)' }}
      >
        <p className="m-0 text-[14px] leading-[21px] text-[var(--text-primary)]">
          {turn.content}
        </p>
      </div>
    );
  }

  const hasProblem = turn.unsupportedClaims && turn.unsupportedClaims.length > 0;

  return (
    <div className="max-w-[85%] self-start">
      <div
        className="rounded-lg px-4 py-2.5"
        style={{
          background: 'var(--surface-1)',
          borderLeft: `2px solid ${
            hasProblem
              ? 'var(--ember-coral)'
              : turn.grounded
                ? 'var(--signal-amber)'
                : 'var(--steel)'
          }`,
        }}
      >
        <p className="m-0 text-[14px] leading-[21px] text-[var(--text-primary)]">
          {turn.content}
        </p>
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {hasProblem ? (
          <Badge tone="coral">⚠ unverified</Badge>
        ) : turn.grounded ? (
          <Badge tone="teal">from your knowledge</Badge>
        ) : (
          <Badge tone="steel">said it would check</Badge>
        )}

        {typeof turn.similarity === 'number' && turn.similarity > 0 && (
          <span className="tabular font-[family-name:var(--font-plex-mono)] text-[11px] text-[var(--text-tertiary)]">
            match {(turn.similarity * 100).toFixed(0)}%
          </span>
        )}

        {turn.sources?.slice(0, 2).map((source, i) => (
          <span key={i} className="text-[11px] text-[var(--text-tertiary)]">
            {source.title}
            {source.heading ? ` · ${source.heading}` : ''}
          </span>
        ))}
      </div>

      {hasProblem && (
        <p className="m-0 mt-1 text-[12px] leading-[17px] text-[var(--ember-coral)]">
          It stated {turn.unsupportedClaims!.join(', ')} — that is not in your
          knowledge base. Add it, or your AI may repeat this to a real customer.
        </p>
      )}
    </div>
  );
}
