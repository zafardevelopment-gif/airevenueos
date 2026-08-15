'use client';

import { forwardRef, useId, useState } from 'react';

/* ---------------------------------------------------------------------------
   Form fields

   Split into its own client-boundary file, separate from primitives.tsx —
   the password reveal toggle needs useState, but everything else in
   primitives (Card, BarList, etc.) is deliberately plain server-renderable
   markup. Marking that whole file 'use client' broke every analytics page:
   a server component can't pass a function prop (like BarList's
   valueFormatter) across a client boundary, and RSC crashed at runtime with
   "Functions cannot be passed directly to Client Components".
   --------------------------------------------------------------------------- */

interface FieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string;
  hint?: string;
}

/**
 * Text input.
 *
 * The label is a real element above the input, never a placeholder — a
 * placeholder-as-label disappears the moment someone starts typing, which is
 * exactly when they most need to check what the field was.
 *
 * Errors are wired with `aria-describedby` and `aria-invalid` so they are
 * announced rather than merely coloured.
 */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, required, type, ...rest },
  ref,
) {
  const id = useId();
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null]
    .filter(Boolean)
    .join(' ');

  // Password fields get a reveal toggle. State lives here rather than in
  // every form that renders one, so `type="password"` is the only thing a
  // caller needs to opt in.
  const isPassword = type === 'password';
  const [revealed, setRevealed] = useState(false);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-[var(--text-secondary)]">
        {label}
        {required && (
          <span className="ml-1 text-[var(--ember-coral)]" aria-hidden="true">
            *
          </span>
        )}
        {required && <span className="sr-only">(required)</span>}
      </label>

      <div className="relative">
        <input
          ref={ref}
          id={id}
          type={isPassword ? (revealed ? 'text' : 'password') : type}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className="h-10 w-full rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none transition-colors duration-[--transition-fast] placeholder:text-[var(--text-disabled)]"
          style={{
            background: 'var(--surface-2)',
            borderColor: error ? 'var(--ember-coral)' : 'var(--border-hairline)',
            paddingRight: isPassword ? '2.5rem' : undefined,
          }}
          {...rest}
        />

        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            aria-label={revealed ? 'Hide password' : 'Show password'}
            aria-pressed={revealed}
            tabIndex={-1}
            className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center text-[var(--text-tertiary)] outline-none hover:text-[var(--text-secondary)]"
          >
            {revealed ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M3 3l18 18M10.58 10.58a2 2 0 002.83 2.83M9.88 4.24A9.53 9.53 0 0112 4c5 0 9 4 10 8-.32 1.27-.94 2.46-1.78 3.47M6.6 6.6C4.4 8 2.9 9.9 2 12c1 4 5 8 10 8 1.5 0 2.9-.35 4.14-.98"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M2 12c1-4 5-8 10-8s9 4 10 8c-1 4-5 8-10 8s-9-4-10-8z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            )}
          </button>
        )}
      </div>

      {hint && !error && (
        <p id={hintId} className="m-0 text-[12px] text-[var(--text-tertiary)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="m-0 text-[12px] text-[var(--ember-coral)]">
          {error}
        </p>
      )}
    </div>
  );
});
