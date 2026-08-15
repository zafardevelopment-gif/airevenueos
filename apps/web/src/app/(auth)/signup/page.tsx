import { Suspense } from 'react';
import { SignUpForm } from './signup-form';

/**
 * Server wrapper around the client signup form.
 *
 * The form reads `?plan=<slug>` (carried from the pricing page, screen 2)
 * via `useSearchParams`, which requires a Suspense boundary to avoid
 * de-opting the whole route from static generation at build time.
 */
export default function SignUpPage() {
  return (
    <Suspense>
      <SignUpForm />
    </Suspense>
  );
}
