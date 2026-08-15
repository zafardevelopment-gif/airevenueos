import { forwardRef, useId } from 'react';

/* ---------------------------------------------------------------------------
   Card — hairline border on a raised surface, per the brief's "1px Steel
   dividers rather than heavy drop shadows".
   --------------------------------------------------------------------------- */

export function Card({
  children,
  padded = true,
  className = '',
}: {
  children: React.ReactNode;
  padded?: boolean;
  className?: string;
}) {
  return (
    <section
      className={`rounded-lg border bg-[var(--surface-1)] ${padded ? 'p-5' : ''} ${className}`}
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold leading-[26px] text-[var(--text-primary)]">
        {title}
      </h2>
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   StatTile
   --------------------------------------------------------------------------- */

/**
 * A single headline metric.
 *
 * Trend direction is carried by an arrow glyph as well as colour — Circuit
 * Teal and Ember Coral must never be the only thing distinguishing "up" from
 * "down", both for colour-vision deficiency and because the two hues sit close
 * together at small sizes.
 */
export function StatTile({
  label,
  value,
  delta,
  hint,
}: {
  label: string;
  value: string | number;
  delta?: { direction: 'up' | 'down' | 'flat'; text: string; good?: boolean };
  hint?: string;
}) {
  const deltaColor =
    delta?.direction === 'flat'
      ? 'var(--text-tertiary)'
      : (delta?.good ?? delta?.direction === 'up')
        ? 'var(--circuit-teal)'
        : 'var(--ember-coral)';

  const arrow =
    delta?.direction === 'up' ? '▲' : delta?.direction === 'down' ? '▼' : '—';

  return (
    <Card>
      <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </p>
      <p className="tabular m-0 mt-2 font-[family-name:var(--font-space-grotesk)] text-[40px] font-semibold leading-[44px] text-[var(--text-primary)]">
        {value}
      </p>
      {delta && (
        <p className="m-0 mt-1 text-[12px] leading-[17px]" style={{ color: deltaColor }}>
          <span aria-hidden="true">{arrow}</span> {delta.text}
        </p>
      )}
      {hint && (
        <p className="m-0 mt-1 text-[12px] text-[var(--text-tertiary)]">{hint}</p>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------------------
   Form fields — Field itself (with the password reveal toggle) lives in
   ./field.tsx, which needs 'use client' for useState. SelectField has no
   client-only hooks, so it stays here and stays server-renderable.
   --------------------------------------------------------------------------- */

interface SelectFieldProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  label: string;
  error?: string;
  options: readonly { value: string; label: string }[];
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
  function SelectField({ label, error, options, required, ...rest }, ref) {
    const id = useId();
    const errorId = `${id}-error`;

    return (
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={id}
          className="text-[13px] font-medium text-[var(--text-secondary)]"
        >
          {label}
          {required && (
            <span className="ml-1 text-[var(--ember-coral)]" aria-hidden="true">
              *
            </span>
          )}
        </label>
        <select
          ref={ref}
          id={id}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-10 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none"
          style={{
            background: 'var(--surface-2)',
            borderColor: error ? 'var(--ember-coral)' : 'var(--border-hairline)',
          }}
          {...rest}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {error && (
          <p id={errorId} className="m-0 text-[12px] text-[var(--ember-coral)]">
            {error}
          </p>
        )}
      </div>
    );
  },
);

/* ---------------------------------------------------------------------------
   Badge / Alert
   --------------------------------------------------------------------------- */

type Tone = 'amber' | 'teal' | 'coral' | 'steel';

const TONES: Record<Tone, { bg: string; border: string; fg: string }> = {
  amber: {
    bg: 'var(--amber-tint)',
    border: 'var(--amber-tint-border)',
    fg: 'var(--signal-amber)',
  },
  teal: {
    bg: 'var(--teal-tint)',
    border: 'var(--teal-tint-border)',
    fg: 'var(--circuit-teal)',
  },
  coral: {
    bg: 'var(--coral-tint)',
    border: 'var(--coral-tint-border)',
    fg: 'var(--ember-coral)',
  },
  steel: {
    bg: 'var(--steel-tint)',
    border: 'var(--steel-tint-border)',
    fg: 'var(--text-secondary)',
  },
};

export function Badge({ tone = 'steel', children }: { tone?: Tone; children: React.ReactNode }) {
  const t = TONES[tone];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.06em]"
      style={{ background: t.bg, borderColor: t.border, color: t.fg }}
    >
      {children}
    </span>
  );
}

export function Alert({
  tone = 'amber',
  title,
  children,
  action,
}: {
  tone?: Tone;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const t = TONES[tone];
  return (
    <div
      role="alert"
      className="rounded-md border p-4"
      style={{ background: t.bg, borderColor: t.border }}
    >
      <p className="m-0 text-[14px] font-semibold" style={{ color: t.fg }}>
        {title}
      </p>
      {children && (
        <div className="mt-1 text-[13px] leading-[19px] text-[var(--text-secondary)]">
          {children}
        </div>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   BarList — a horizontal bar chart rendered as a semantic list.
   --------------------------------------------------------------------------- */

/**
 * Ranked comparison of a metric across a handful of named rows (campaigns,
 * products, employees, lead sources). Deliberately not a chart library — a
 * `<ul>` of proportionally-widthed bars renders identically for a screen
 * reader (each row is just its label and value) and needs no client JS,
 * which every analytics breakdown screen benefits from since they are pure
 * server components reading from `analytics_daily`.
 */
export function BarList({
  rows,
  valueFormatter = (v) => v.toLocaleString('en-IN'),
}: {
  rows: { label: string; value: number; hint?: string }[];
  valueFormatter?: (value: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));

  if (rows.length === 0) {
    return <p className="m-0 text-[13px] text-[var(--text-tertiary)]">No data for this period yet.</p>;
  }

  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((row) => (
        <li key={row.label} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate text-[13px] text-[var(--text-primary)]">{row.label}</span>
            <span className="tabular shrink-0 font-[family-name:var(--font-plex-mono)] text-[13px] text-[var(--text-secondary)]">
              {valueFormatter(row.value)}
              {row.hint && <span className="ml-1.5 text-[var(--text-tertiary)]">{row.hint}</span>}
            </span>
          </div>
          <div className="h-1.5 rounded-full" style={{ background: 'var(--surface-3)' }}>
            <div
              className="h-1.5 rounded-full"
              style={{
                width: `${Math.max(2, (row.value / max) * 100)}%`,
                background: 'var(--signal-amber)',
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ---------------------------------------------------------------------------
   EmptyState — an invitation to act, never a dead end.
   --------------------------------------------------------------------------- */

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      className="rounded-lg border border-dashed p-10 text-center"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <p className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
        {title}
      </p>
      {description && (
        <p className="mx-auto mt-2 max-w-md text-[14px] text-[var(--text-secondary)]">
          {description}
        </p>
      )}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
