'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardHeader, Field, Button, Alert, EmptyState } from '@arvo/ui';
import { createTask, completeTask } from './actions';

interface Task {
  id: string;
  title: string;
  due_at: string | null;
  status: string;
  lead_id: string | null;
  leadName: string | null;
}

export function TasksList({ tasks }: { tasks: Task[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const open = tasks.filter((t) => t.status === 'open');
  const completed = tasks.filter((t) => t.status === 'completed');

  function onCreate(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createTask(formData);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  function onComplete(taskId: string) {
    setError(null);
    startTransition(async () => {
      const result = await completeTask(taskId);
      if (result.ok) router.refresh();
      else setError(result.error.message);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader title="New task" />
        {error && (
          <div className="mb-3">
            <Alert tone="coral" title="Could not save">
              {error}
            </Alert>
          </div>
        )}
        <form
          action={(formData) => {
            onCreate(formData);
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="flex-1">
            <Field label="Task" name="title" required placeholder="Call back about pricing" />
          </div>
          <Field label="Due" name="dueAt" type="datetime-local" />
          <Button type="submit" variant="primary" size="sm" loading={pending}>
            Add
          </Button>
        </form>
      </Card>

      {open.length === 0 ? (
        <EmptyState title="Nothing open" description="You're all caught up." />
      ) : (
        <Card padded={false}>
          <ul className="m-0 list-none p-0">
            {open.map((task) => (
              <li
                key={task.id}
                className="flex flex-wrap items-center gap-3 border-b px-4 py-3 last:border-0"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <input
                  type="checkbox"
                  aria-label={`Mark "${task.title}" as complete`}
                  onChange={() => onComplete(task.id)}
                  disabled={pending}
                  className="h-4 w-4"
                />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[14px] text-[var(--text-primary)]">
                    {task.title}
                  </p>
                  {task.leadName && (
                    <Link
                      href={`/leads/${task.lead_id}`}
                      className="text-[12px] text-[var(--text-tertiary)] no-underline hover:text-[var(--signal-amber)]"
                    >
                      {task.leadName}
                    </Link>
                  )}
                </div>
                {task.due_at && (
                  <span className="font-[family-name:var(--font-plex-mono)] text-[12px] text-[var(--text-tertiary)]">
                    {new Date(task.due_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {completed.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[13px] text-[var(--text-tertiary)]">
            Completed ({completed.length})
          </summary>
          <ul className="m-0 mt-2 list-none p-0">
            {completed.map((task) => (
              <li key={task.id} className="py-1.5 text-[13px] text-[var(--text-tertiary)] line-through">
                {task.title}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
