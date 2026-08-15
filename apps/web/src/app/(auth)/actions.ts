'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { clientEnv, ALL_INDUSTRIES } from '@arvo/config';
import {
  type Result,
  ok,
  err,
  appError,
  errorFor,
  checkRateLimit,
  resetRateLimit,
  createMemoryRateLimitStore,
} from '@arvo/core/shared';
import { supabaseServer } from '@/lib/auth';

/**
 * Login throttling store.
 *
 * Module-level so it survives across server action invocations within one
 * Node process — fine for the current single-instance deployment. If this
 * app ever runs across multiple instances (serverless, multi-pod), swap
 * `createMemoryRateLimitStore()` for a shared store (e.g. Redis-backed) with
 * the same `RateLimitStore` shape; nothing else here would need to change.
 */
const loginAttempts = createMemoryRateLimitStore();
const LOGIN_RATE_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000 }; // 5 attempts / 10 min

/**
 * Authentication actions.
 *
 * Phase 1 scope is deliberately email + password only. The brief defers
 * OAuth, 2FA and SSO — but nothing here forecloses them: Supabase Auth adds
 * providers without touching these actions, and the JWT claims hook that
 * drives RLS is provider-agnostic.
 *
 * Every action returns Result rather than throwing, so forms render errors
 * inline instead of hitting an error boundary.
 */

const emailSchema = z
  .string()
  .min(1, 'Enter your email address.')
  .email('That does not look like a valid email address.');

/**
 * Password rules follow NIST 800-63B: length is what matters, composition
 * rules mostly produce predictable substitutions and worse memorability.
 */
const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters — length matters more than symbols.')
  .max(200, 'That password is too long.');

const signUpSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(1, 'Enter your name.').max(120),
  companyName: z.string().trim().min(2, 'Enter your company name.').max(200),
  industry: z.enum(
    ALL_INDUSTRIES.map((i) => i.value) as [string, ...string[]],
    { message: 'Choose the closest industry.' },
  ),
  // Carried from the pricing page (`/signup?plan=<slug>`) — validated only
  // as a plausible slug shape here; an unknown slug is not an error, since
  // `provision_tenant` (migration 0019) silently skips a subscription rather
  // than failing signup over a stale/mistyped plan link.
  planSlug: z.string().trim().regex(/^[a-z0-9-]+$/).optional(),
});

function fieldError(error: z.ZodError) {
  const issue = error.issues[0];
  return appError('VALIDATION', issue?.message ?? 'Check the form and try again.', {
    ...(issue?.path[0] ? { field: String(issue.path[0]) } : {}),
  });
}

// ---------------------------------------------------------------------------
// Sign up
// ---------------------------------------------------------------------------

export async function signUp(
  formData: FormData,
): Promise<Result<{ needsVerification: boolean }>> {
  const parsed = signUpSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
    fullName: formData.get('fullName'),
    companyName: formData.get('companyName'),
    industry: formData.get('industry'),
    planSlug: formData.get('planSlug') || undefined,
  });

  if (!parsed.success) return err(fieldError(parsed.error));

  const { email, password, fullName, companyName, industry, planSlug } = parsed.data;
  const supabase = await supabaseServer();

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${clientEnv.NEXT_PUBLIC_APP_URL}/auth/callback`,
      // Carried so the callback can provision the tenant after verification.
      data: { full_name: fullName, company_name: companyName, industry, plan_slug: planSlug ?? null },
    },
  });

  if (error) {
    // Supabase reports an existing address as a generic failure. Rather than
    // confirming which emails are registered — an account-enumeration vector —
    // point the user at password reset without asserting the account exists.
    if (error.code === 'email_exists' || error.message.toLowerCase().includes('already')) {
      return err(
        appError(
          'CONFLICT',
          'That email cannot be used to sign up. If you already have an account, reset your password.',
          { field: 'email' },
        ),
      );
    }

    // Below are cases where Supabase's own error is already specific and
    // useful — surfacing it beats the generic fallback. Everything else
    // (unexpected_failure, signup_disabled, provider outages, ...) falls
    // through to that fallback, but gets logged so it's diagnosable instead
    // of a silent "try again".
    switch (error.code) {
      case 'email_address_invalid':
        return err(
          appError('VALIDATION', 'That does not look like a valid email address.', {
            field: 'email',
          }),
        );
      case 'weak_password':
        return err(
          appError(
            'VALIDATION',
            'That password is too easy to guess. Try something longer or less common.',
            { field: 'password' },
          ),
        );
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return err(
          appError(
            'RATE_LIMITED',
            'Too many attempts. Wait a few minutes and try again.',
          ),
        );
      case 'signup_disabled':
      case 'email_provider_disabled':
        return err(
          appError(
            'FORBIDDEN',
            'Sign-ups are temporarily unavailable. Contact support.',
          ),
        );
    }

    console.error('[signUp] Supabase signUp failed', {
      code: error.code,
      message: error.message,
    });
    return err(appError('INTERNAL', 'We could not create your account. Try again.'));
  }

  // Session present means email confirmation is disabled (local dev).
  // Provision immediately; otherwise the callback route does it post-verify.
  if (data.session) {
    const { error: rpcError } = await supabase.rpc('provision_tenant', {
      p_company_name: companyName,
      p_industry: industry,
      p_full_name: fullName,
      p_plan_slug: planSlug ?? null,
    });

    if (rpcError) {
      console.error('[signUp] provisioning failed', rpcError.message);
      return err(
        appError('INTERNAL', 'Your account was created but the workspace was not. Contact support.'),
      );
    }

    // Same reason as provisionWorkspace below: the JWT issued at signUp
    // predates the profile row, so it carries no tenant claim. Without this
    // refresh, requireSession() on the very next page finds no tenant and
    // bounces the brand-new user to /signup/workspace instead of onboarding.
    await supabase.auth.refreshSession();

    return ok({ needsVerification: false });
  }

  return ok({ needsVerification: true });
}

/**
 * Provisions a workspace for an already-authenticated user.
 *
 * Recovery path for an account whose tenant was never created — the RPC's own
 * guards reject a second call, so this cannot be used to create extra tenants.
 */
export async function provisionWorkspace(formData: FormData): Promise<Result<null>> {
  const parsed = signUpSchema
    .pick({ companyName: true, industry: true })
    .extend({ fullName: z.string().trim().max(120).optional() })
    .safeParse({
      companyName: formData.get('companyName'),
      industry: formData.get('industry'),
      fullName: formData.get('fullName') ?? undefined,
    });

  if (!parsed.success) return err(fieldError(parsed.error));

  const supabase = await supabaseServer();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return err(appError('UNAUTHENTICATED', 'Sign in again to continue.'));
  }

  const { error } = await supabase.rpc('provision_tenant', {
    p_company_name: parsed.data.companyName,
    p_industry: parsed.data.industry,
    p_full_name: parsed.data.fullName ?? null,
  });

  if (error) {
    console.error('[provisionWorkspace] provisioning failed', error);
    return err(appError('INTERNAL', 'We could not create your workspace. Try again.'));
  }

  // The current JWT predates the profile row and carries no tenant claim, so
  // every RLS policy would deny this user until the session is refreshed.
  await supabase.auth.refreshSession();

  return ok(null);
}

// ---------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------

export async function signIn(formData: FormData): Promise<Result<{ next: string }>> {
  const parsed = z
    .object({ email: emailSchema, password: z.string().min(1, 'Enter your password.') })
    .safeParse({
      email: formData.get('email'),
      password: formData.get('password'),
    });

  if (!parsed.success) return err(fieldError(parsed.error));

  // Keyed by email, not IP: a script guessing passwords against one account
  // gets locked out regardless of how many IPs it spreads across. This
  // trades off a shared mailbox's users being able to lock each other out,
  // which is an acceptable cost against credential stuffing.
  const rateLimitKey = parsed.data.email.trim().toLowerCase();
  const rateLimit = checkRateLimit(loginAttempts, rateLimitKey, LOGIN_RATE_LIMIT);

  if (!rateLimit.allowed) {
    const retryAt = new Date(rateLimit.retryAt!);
    const waitMinutes = Math.max(1, Math.ceil((rateLimit.retryAt! - Date.now()) / 60_000));
    return err(
      appError(
        'RATE_LIMITED',
        `Too many failed attempts. Try again in ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}.`,
        { retryAt },
      ),
    );
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    // One message for both wrong-password and no-such-account, deliberately:
    // distinguishing them tells an attacker which emails are registered.
    return err(
      appError('UNAUTHENTICATED', 'That email and password do not match.', {
        field: 'password',
      }),
    );
  }

  // A real sign-in clears the counter so a legitimate user who mistyped a
  // few times isn't left throttled after finally getting it right.
  resetRateLimit(loginAttempts, rateLimitKey);

  const rawNext = formData.get('next');
  // Only same-origin relative paths — an open redirect here would let a
  // phishing link bounce users to an attacker's page through our domain.
  const next =
    typeof rawNext === 'string' && rawNext.startsWith('/') && !rawNext.startsWith('//')
      ? rawNext
      : '/dashboard';

  return ok({ next });
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

export async function requestPasswordReset(formData: FormData): Promise<Result<null>> {
  const parsed = emailSchema.safeParse(formData.get('email'));
  if (!parsed.success) return err(fieldError(parsed.error));

  const supabase = await supabaseServer();
  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${clientEnv.NEXT_PUBLIC_APP_URL}/reset-password`,
  });

  // Always report success regardless of whether the account exists, for the
  // same enumeration reason as above.
  return ok(null);
}

export async function updatePassword(formData: FormData): Promise<Result<null>> {
  const parsed = z
    .object({
      password: passwordSchema,
      confirm: z.string(),
    })
    .refine((v) => v.password === v.confirm, {
      message: 'The two passwords do not match.',
      path: ['confirm'],
    })
    .safeParse({
      password: formData.get('password'),
      confirm: formData.get('confirm'),
    });

  if (!parsed.success) return err(fieldError(parsed.error));

  const supabase = await supabaseServer();

  // A valid recovery session is required; without it this would be an
  // unauthenticated password change.
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return err(
      appError(
        'UNAUTHENTICATED',
        'This reset link has expired. Request a new one.',
      ),
    );
  }

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return err(errorFor('INTERNAL'));

  return ok(null);
}

// ---------------------------------------------------------------------------
// Sign out
// ---------------------------------------------------------------------------

export async function signOut(): Promise<never> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  redirect('/login');
}

export async function resendVerification(formData: FormData): Promise<Result<null>> {
  const parsed = emailSchema.safeParse(formData.get('email'));
  if (!parsed.success) return err(fieldError(parsed.error));

  const supabase = await supabaseServer();
  await supabase.auth.resend({
    type: 'signup',
    email: parsed.data,
    options: { emailRedirectTo: `${clientEnv.NEXT_PUBLIC_APP_URL}/auth/callback` },
  });

  return ok(null);
}
