import { forwardRef } from 'react';

/**
 * Button.
 *
 * The loading state keeps the label visible rather than swapping in a bare
 * spinner — a user who looks away and back must still know what the button
 * was going to do. `aria-busy` and a disabled state prevent double-submits.
 */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

export interface ButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  fullWidth?: boolean;
  className?: string;
}

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-9 px-4 text-[14px]',
  lg: 'h-11 px-5 text-[15px]',
};

const VARIANTS: Record<Variant, React.CSSProperties> = {
  primary: {
    background: 'var(--signal-amber)',
    borderColor: 'var(--signal-amber)',
    color: 'var(--deep-slate)',
  },
  secondary: {
    background: 'transparent',
    borderColor: 'var(--border-strong)',
    color: 'var(--text-primary)',
  },
  ghost: {
    background: 'transparent',
    borderColor: 'transparent',
    color: 'var(--text-secondary)',
  },
  // Outline rather than a solid fill: a destructive button that shouts on
  // every render trains people to ignore it. Solid coral is reserved for the
  // confirmation step inside a destructive dialog.
  danger: {
    background: 'transparent',
    borderColor: 'var(--ember-coral)',
    color: 'var(--ember-coral)',
  },
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    fullWidth = false,
    disabled,
    children,
    style,
    className = '',
    ...rest
  },
  ref,
) {
  const isDisabled = disabled ?? loading;

  return (
    <button
      ref={ref}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={[
        'inline-flex items-center justify-center gap-2 rounded-md border font-medium',
        'transition-colors duration-[--transition-fast]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'hover:not-disabled:brightness-110',
        SIZES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ ...VARIANTS[variant], ...style }}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
});

function Spinner() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      className="animate-spin"
    >
      <circle
        cx="7"
        cy="7"
        r="5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray="26"
        strokeDashoffset="18"
        strokeLinecap="round"
      />
    </svg>
  );
}
