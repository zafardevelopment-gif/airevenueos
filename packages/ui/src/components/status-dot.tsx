import { employeeStatus, type EmployeeStatusKey } from '@arvo/config';

/**
 * Live status indicator — the atom of the Shift Board motif.
 *
 * Three accessibility properties are load-bearing here, not polish:
 *
 *  1. The label always renders alongside the dot. Status is never conveyed by
 *     hue alone — Signal Amber and Ember Coral are adjacent hues and are the
 *     difference between "working" and "needs attention".
 *
 *  2. The pulse animates only on live states, so motion always means work is
 *     happening. Under `prefers-reduced-motion` the animation stops and a
 *     static glyph takes over, preserving the information.
 *
 *  3. Live states announce politely to screen readers when they change.
 */

interface StatusDotProps {
  status: EmployeeStatusKey;
  /** Hide the text label. Only for dense contexts that already state status nearby. */
  labelHidden?: boolean;
  size?: 'sm' | 'md';
}

export function StatusDot({ status, labelHidden = false, size = 'md' }: StatusDotProps) {
  const config = employeeStatus[status];
  const dotSize = size === 'sm' ? 6 : 8;

  return (
    <span
      className="inline-flex items-center gap-2"
      role={config.pulse ? 'status' : undefined}
      aria-live={config.pulse ? 'polite' : undefined}
    >
      <span
        aria-hidden="true"
        data-pulse={config.pulse || undefined}
        className="status-dot shrink-0 rounded-full"
        style={{
          width: dotSize,
          height: dotSize,
          backgroundColor: config.color,
          color: config.color,
          animation: config.pulse ? 'pulse-live 2s ease-out infinite' : undefined,
        }}
      />
      <span
        className={
          labelHidden
            ? 'sr-only'
            : 'font-[family-name:var(--font-plex-sans)] text-[11px] font-semibold uppercase tracking-[0.06em]'
        }
        style={labelHidden ? undefined : { color: config.color }}
      >
        {config.label}
      </span>
    </span>
  );
}
