'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { type Result, ok, err, appError } from '@arvo/core/shared';
import { audit } from '@arvo/db';
import { requirePlatformAdmin, supabaseServer } from '@/lib/auth';

/**
 * Platform-admin actions.
 *
 * Every one of these is audited. The audit row is written by the underlying
 * Postgres RPC inside the same transaction as the change, so a partial failure
 * cannot leave a change without its corresponding log entry.
 */

const reasonSchema = z
  .string()
  .trim()
  .min(10, 'Give a reason of at least 10 characters — this goes in the audit log.')
  .max(500);

/**
 * Request metadata for the audit trail.
 *
 * Keys are omitted rather than set to `undefined` because `exactOptionalPropertyTypes`
 * distinguishes "absent" from "present but undefined", and AuditEntry means the former.
 */
async function requestContext(): Promise<{ ipAddress?: string; userAgent?: string }> {
  const headerList = await headers();

  const ip =
    headerList.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    headerList.get('x-real-ip') ??
    null;
  const agent = headerList.get('user-agent');

  return {
    ...(ip ? { ipAddress: ip } : {}),
    ...(agent ? { userAgent: agent } : {}),
  };
}

// ---------------------------------------------------------------------------
// Impersonation
// ---------------------------------------------------------------------------

/**
 * Starts an impersonation session.
 *
 * The RPC writes the audit row *before* creating the session, so an
 * interrupted call leaves evidence of the attempt rather than an untracked
 * session. Sessions expire after 15 minutes and are read-only unless write
 * access is explicitly requested.
 *
 * Note: minting the actual `act_as_tenant` JWT claim requires a custom token
 * exchange that Supabase's client SDK cannot do alone. Phase 1 records the
 * session and drives the UI banner; the claim injection lands with the admin
 * API integration. Until then an admin sees the tenant through the read-only
 * admin views rather than the tenant app itself.
 */
export async function startImpersonation(
  tenantId: string,
  reason: string,
  writeEnabled = false,
): Promise<Result<{ sessionId: string; expiresAt: string }>> {
  await requirePlatformAdmin();

  const parsedReason = reasonSchema.safeParse(reason);
  if (!parsedReason.success) {
    return err(
      appError('VALIDATION', parsedReason.error.issues[0]?.message ?? 'Reason required.', {
        field: 'reason',
      }),
    );
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('start_impersonation', {
    p_tenant_id: tenantId,
    p_reason: parsedReason.data,
    p_write_enabled: writeEnabled,
  });

  if (error || !data?.[0]) {
    return err(appError('INTERNAL', 'Could not start the session. Try again.'));
  }

  revalidatePath('/admin/tenants');
  return ok({ sessionId: data[0].session_id, expiresAt: data[0].expires_at });
}

export async function endImpersonation(sessionId?: string): Promise<Result<null>> {
  const supabase = await supabaseServer();

  if (sessionId) {
    await supabase.rpc('end_impersonation', { p_session_id: sessionId });
  }

  revalidatePath('/admin/tenants');
  return ok(null);
}

// ---------------------------------------------------------------------------
// Tenant status
// ---------------------------------------------------------------------------

export async function setTenantStatus(formData: FormData): Promise<Result<null>> {
  const session = await requirePlatformAdmin();

  const parsed = z
    .object({
      tenantId: z.string().uuid(),
      status: z.enum(['trial', 'active', 'suspended', 'cancelled']),
      reason: reasonSchema,
    })
    .safeParse({
      tenantId: formData.get('tenantId'),
      status: formData.get('status'),
      reason: formData.get('reason'),
    });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return err(
      appError('VALIDATION', issue?.message ?? 'Check the form.', {
        ...(issue?.path[0] ? { field: String(issue.path[0]) } : {}),
      }),
    );
  }

  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('set_tenant_status', {
    p_tenant_id: parsed.data.tenantId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason,
  });

  if (error) {
    return err(appError('INTERNAL', 'Could not update the account. Try again.'));
  }

  // The RPC audits the change itself; this adds request context (IP, UA) the
  // database cannot see.
  const context = await requestContext();
  await audit({
    tenantId: parsed.data.tenantId,
    actorUserId: session.userId,
    action: parsed.data.status === 'suspended' ? 'tenant.suspend' : 'tenant.activate',
    resourceType: 'tenant',
    resourceId: parsed.data.tenantId,
    reason: parsed.data.reason,
    ...context,
  });

  revalidatePath('/admin/tenants');
  revalidatePath(`/admin/tenants/${parsed.data.tenantId}`);
  return ok(null);
}
