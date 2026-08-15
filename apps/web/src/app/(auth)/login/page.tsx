import { Suspense } from 'react';
import { LoginForm } from './login-form';

/**
 * The form reads `?next=` and `?reset=` via useSearchParams, which opts the
 * component into client-side rendering. Wrapping it in Suspense lets the rest
 * of the page prerender statically instead of forcing the whole route to be
 * dynamic.
 */
export default function LoginPage() {
  return (
    <Suspense fallback={<LoginSkeleton />}>
      <LoginForm />
    </Suspense>
  );
}

/** Matches the form's final layout so nothing shifts when it hydrates. */
function LoginSkeleton() {
  return (
    <div aria-hidden="true" className="animate-pulse">
      <div
        className="h-[38px] w-40 rounded"
        style={{ background: 'var(--surface-2)' }}
      />
      <div
        className="mb-8 mt-3 h-[23px] w-64 rounded"
        style={{ background: 'var(--surface-2)' }}
      />
      <div className="flex flex-col gap-4">
        <div className="h-[62px] rounded" style={{ background: 'var(--surface-2)' }} />
        <div className="h-[62px] rounded" style={{ background: 'var(--surface-2)' }} />
        <div className="h-11 rounded" style={{ background: 'var(--surface-2)' }} />
      </div>
    </div>
  );
}
