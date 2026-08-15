'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Field, SelectField, Button, Alert, Badge } from '@arvo/ui';
import { lintTemplateDraft, submitTemplate } from './actions';

/**
 * Template submission with pre-flight linting.
 *
 * Lints on blur rather than only at submit — a rejection costs the customer
 * a day of waiting (setup guide), so catching the mechanical issues (bare
 * link, non-sequential variables, wrong name format) before they submit is
 * the entire point of this form existing separately from a bare textarea.
 */
export function TemplateForm() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [linting, startLintTransition] = useTransition();
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [issues, setIssues] = useState<{ severity: 'error' | 'warning'; message: string }[]>([]);
  const [done, setDone] = useState(false);

  function onCheck(formData: FormData) {
    startLintTransition(async () => {
      const result = await lintTemplateDraft(formData);
      if (result.ok) setIssues(result.value.issues);
    });
  }

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await submitTemplate(formData);
      if (result.ok) {
        setDone(true);
        router.refresh();
      } else {
        setError({
          message: result.error.message,
          ...(result.error.field ? { field: result.error.field } : {}),
        });
      }
    });
  }

  if (done) {
    return (
      <Alert tone="teal" title="Submitted">
        Meta usually replies within a few hours to a day for standard templates.
      </Alert>
    );
  }

  const hasErrors = issues.some((i) => i.severity === 'error');

  return (
    <form action={onSubmit} className="flex flex-col gap-3" noValidate>
      {error && !error.field && (
        <Alert tone="coral" title="Could not submit">
          {error.message}
        </Alert>
      )}

      <Field
        label="Template name"
        name="name"
        required
        placeholder="welcome_v1"
        hint="Lowercase letters, numbers and underscores only."
        onBlur={(e) => {
          const form = e.currentTarget.form;
          if (form) onCheck(new FormData(form));
        }}
        {...(error?.field === 'name' ? { error: error.message } : {})}
      />

      <SelectField
        label="Category"
        name="category"
        required
        defaultValue="utility"
        options={[
          { value: 'utility', label: 'Utility (follows up on something the customer started)' },
          { value: 'marketing', label: 'Marketing (needs opt-in, slower to approve)' },
        ]}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="template-body" className="text-[13px] font-medium text-[var(--text-secondary)]">
          Message
        </label>
        <textarea
          id="template-body"
          name="body"
          rows={4}
          placeholder="Hi {{1}}, thanks for your interest in {{2}}. Reply here with any questions."
          onBlur={(e) => {
            const form = e.currentTarget.form;
            if (form) onCheck(new FormData(form));
          }}
          className="resize-y rounded-md border px-3 py-2 text-[14px] leading-[21px] text-[var(--text-primary)] outline-none"
          style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
        />
        {error?.field === 'body' && (
          <p className="m-0 text-[12px] text-[var(--ember-coral)]">{error.message}</p>
        )}
      </div>

      {linting && <p className="m-0 text-[12px] text-[var(--text-tertiary)]">Checking…</p>}

      {issues.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {issues.map((issue, i) => (
            <div key={i} className="flex items-start gap-2 text-[12px]">
              <Badge tone={issue.severity === 'error' ? 'coral' : 'amber'}>
                {issue.severity}
              </Badge>
              <span className="text-[var(--text-secondary)]">{issue.message}</span>
            </div>
          ))}
        </div>
      )}

      <div>
        <Button type="submit" variant="primary" size="sm" loading={pending} disabled={hasErrors}>
          Submit for approval
        </Button>
      </div>
    </form>
  );
}
