import { redirect } from 'next/navigation';
import { supabaseServer } from '@/lib/auth';
import { ResetPasswordForm } from './reset-password-form';

/**
 * Server wrapper that exchanges the recovery link's `code` for a session
 * before the form ever renders.
 *
 * `requestPasswordReset` (in `../actions.ts`) points Supabase's recovery
 * email straight at `/reset-password?code=...` rather than at
 * `/auth/callback` — that route's post-exchange logic (tenant provisioning,
 * redirect to onboarding) is specific to signup confirmation and wrong for a
 * password reset. So this page does its own, narrower exchange.
 *
 * Without this step there is no session for `updatePassword`'s server action
 * to check, and every reset would fail with "This reset link has expired."
 * regardless of how fresh the link was — the code lives only in the URL,
 * and the browser client this app doesn't use has no chance to consume it.
 */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; error_description?: string }>;
}) {
  const params = await searchParams;

  if (params.error_description) {
    redirect(`/login?error=${encodeURIComponent('That link has expired. Request a new one.')}`);
  }

  if (params.code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(params.code);

    if (error) {
      redirect(
        `/login?error=${encodeURIComponent('That link has expired or was already used. Request a new one.')}`,
      );
    }
  }

  return <ResetPasswordForm />;
}
