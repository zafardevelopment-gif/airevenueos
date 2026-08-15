/**
 * Result type — errors as values, not exceptions.
 *
 * Server actions return these so the UI must handle failure explicitly rather
 * than relying on a try/catch someone may forget. It also keeps internal
 * detail out of the client: an AppError carries a message written for a user,
 * never a stack trace or a database error string.
 */

export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

export const isOk = <T, E>(r: Result<T, E>): r is { ok: true; value: T } => r.ok;
export const isErr = <T, E>(r: Result<T, E>): r is { ok: false; error: E } => !r.ok;

/** Maps the success value, passing failures through untouched. */
export function mapResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => U,
): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}

/** Chains fallible operations, short-circuiting on the first failure. */
export async function andThen<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => Promise<Result<U, E>>,
): Promise<Result<U, E>> {
  return result.ok ? fn(result.value) : result;
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}

/**
 * Error codes.
 *
 * Kept as a closed union so a `switch` over them can be exhaustively checked —
 * adding a code forces every handler to acknowledge it.
 */
export type AppErrorCode =
  // Input & access
  | 'VALIDATION'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'UNAUTHENTICATED'
  | 'CONFLICT'
  // Compliance — every outbound block reason is distinguishable, because
  // "why didn't my campaign call this lead?" must always have an answer.
  | 'CHANNEL_NOT_LIVE'
  | 'CONSENT_MISSING'
  | 'DND_BLOCKED'
  | 'OUTSIDE_HOURS'
  | 'SESSION_WINDOW_CLOSED'
  | 'TEMPLATE_NOT_APPROVED'
  // Commercial
  | 'USAGE_CAP_EXCEEDED'
  | 'PLAN_LIMIT_REACHED'
  | 'SUBSCRIPTION_INACTIVE'
  // Infrastructure
  | 'PROVIDER_ERROR'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface AppError {
  readonly code: AppErrorCode;
  /** Safe to display verbatim. States what happened and how to fix it. */
  readonly message: string;
  /** Form field this error belongs to, for inline display. */
  readonly field?: string;
  readonly retryable: boolean;
  /** When a retry might succeed — e.g. outside calling hours. */
  readonly retryAt?: Date;
  /** Correlates a user-facing error with server logs. Never a stack trace. */
  readonly traceId?: string;
}

interface AppErrorOptions {
  field?: string;
  retryAt?: Date;
  traceId?: string;
}

/** Codes where retrying the identical request could plausibly succeed. */
const RETRYABLE: ReadonlySet<AppErrorCode> = new Set([
  'RATE_LIMITED',
  'PROVIDER_ERROR',
  'INTERNAL',
  'OUTSIDE_HOURS',
]);

export function appError(
  code: AppErrorCode,
  message: string,
  options: AppErrorOptions = {},
): AppError {
  return {
    code,
    message,
    retryable: RETRYABLE.has(code),
    ...(options.field !== undefined && { field: options.field }),
    ...(options.retryAt !== undefined && { retryAt: options.retryAt }),
    ...(options.traceId !== undefined && { traceId: options.traceId }),
  };
}

/**
 * Default user-facing copy per code.
 *
 * Tone follows the design system: plain, active, from the business owner's
 * side of the screen. Says what to do next, never just what went wrong.
 */
export const DEFAULT_ERROR_MESSAGES: Record<AppErrorCode, string> = {
  VALIDATION: 'Check the highlighted fields and try again.',
  NOT_FOUND: "We couldn't find that. It may have been deleted.",
  FORBIDDEN: "You don't have permission to do this. Ask an admin on your team.",
  UNAUTHENTICATED: 'Your session expired. Sign in again to continue.',
  CONFLICT: 'That already exists. Try a different name.',
  CHANNEL_NOT_LIVE:
    'This channel is still in testing mode. Clear its compliance checklist to go live.',
  CONSENT_MISSING: 'This lead has not agreed to be contacted on this channel.',
  DND_BLOCKED:
    'This number is on the Do Not Disturb registry. You need recorded consent to call it.',
  OUTSIDE_HOURS: 'This is outside your calling hours. It will go out in the next window.',
  SESSION_WINDOW_CLOSED:
    'The 24-hour WhatsApp reply window has closed. Send an approved template instead.',
  TEMPLATE_NOT_APPROVED: 'This template is not approved by Meta yet.',
  USAGE_CAP_EXCEEDED: "You've hit your usage cap for this period. Raise it in Billing.",
  PLAN_LIMIT_REACHED: 'Your plan does not include this. Upgrade to continue.',
  SUBSCRIPTION_INACTIVE: 'Your subscription is inactive. Update billing to continue.',
  PROVIDER_ERROR: 'A service we depend on is having trouble. We are retrying.',
  RATE_LIMITED: 'Too many requests. Wait a moment and try again.',
  INTERNAL: 'Something went wrong on our side. We have been notified.',
};

export const errorFor = (code: AppErrorCode, options?: AppErrorOptions): AppError =>
  appError(code, DEFAULT_ERROR_MESSAGES[code], options);
