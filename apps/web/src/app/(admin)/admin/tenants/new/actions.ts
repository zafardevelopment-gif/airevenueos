'use server';

import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { AdminProvisioningClient } from '@arvo/db';
import { ALL_INDUSTRIES } from '@arvo/config';
import { requirePlatformAdmin } from '@/lib/auth';

const provisionSchema = z.object({
  email: z.string().trim().min(1, 'Enter the customer\'s email.').email('That does not look like a valid email address.'),
  fullName: z.string().trim().min(1, 'Enter their name.').max(120),
  companyName: z.string().trim().min(2, 'Enter the company name.').max(200),
  industry: z.enum(ALL_INDUSTRIES.map((i) => i.value) as [string, ...string[]], {
    message: 'Choose the closest industry.',
  }),
  country: z.string().trim().length(2).default('IN'),
  currency: z.string().trim().length(3).default('INR'),
  timezone: z.string().trim().min(1).default('Asia/Kolkata'),
  planSlug: z.string().trim().optional(),
});

/**
 * Onboarding-on-behalf-of-customer (screen 62).
 *
 * Distinct from impersonation: this creates a brand-new tenant and invites a
 * user who does not exist yet, for the case of a platform admin filling in
 * company basics for a customer over the phone/email rather than the
 * customer self-serving through /signup. See
 * `packages/db/src/admin-provisioning-client.ts` for why this needs the Auth
 * Admin API instead of the same `provision_tenant` RPC self-serve signup uses.
 */
export async function provisionTenantOnBehalfOf(
  formData: FormData,
): Promise<Result<{ tenantId: string }>> {
  const session = await requirePlatformAdmin();

  const parsed = provisionSchema.safeParse({
    email: formData.get('email'),
    fullName: formData.get('fullName'),
    companyName: formData.get('companyName'),
    industry: formData.get('industry'),
    country: formData.get('country') || 'IN',
    currency: formData.get('currency') || 'INR',
    timezone: formData.get('timezone') || 'Asia/Kolkata',
    planSlug: formData.get('planSlug') || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(appError('VALIDATION', issue?.message ?? 'Check the form and try again.'));
  }

  try {
    const { tenantId } = await AdminProvisioningClient.provisionOnBehalfOf({
      email: parsed.data.email,
      fullName: parsed.data.fullName,
      companyName: parsed.data.companyName,
      industry: parsed.data.industry,
      country: parsed.data.country,
      currency: parsed.data.currency,
      timezone: parsed.data.timezone,
      planSlug: parsed.data.planSlug ?? null,
      createdByAdminId: session.userId,
    });

    return ok({ tenantId });
  } catch (cause) {
    console.error('[admin/tenants/new] provisioning failed', cause);
    return err(appError('INTERNAL', 'We could not create that workspace. Check the email is not already registered.'));
  }
}
