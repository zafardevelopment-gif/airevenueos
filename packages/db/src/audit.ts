import { serviceClient } from './internal/service-client';
import type { Json } from './generated/database.types';

/**
 * Audit logging.
 *
 * Writes go through the service role because `audit_logs` has no client-facing
 * INSERT policy — the trail cannot be forged or erased through the API by any
 * role, including a tenant owner or a platform admin using the normal app.
 *
 * Actions listed in `REASON_REQUIRED` are rejected by a database CHECK
 * constraint without a reason of 10+ characters. The type below enforces the
 * same rule at compile time so the failure surfaces in the editor rather than
 * at runtime.
 */

export const AUDIT_ACTIONS = [
  'tenant.created', 'tenant.suspend', 'tenant.activate', 'tenant.updated',
  'impersonation.start', 'impersonation.end',
  'user.invited', 'user.role_changed', 'user.removed',
  'data.export', 'data.delete',
  'channel.state_changed', 'apikey.created', 'apikey.revoked',
  'prompt.published', 'prompt.rolled_back',
  /*
   * Billing. Audited because every one of these changes what the customer is
   * charged, and "why did my bill change?" must have an answer that does not
   * depend on reading the payment provider's dashboard. `subscription.checkout`
   * records the intent; the provider webhook records the outcome.
   */
  'subscription.checkout', 'subscription.plan_changed', 'subscription.cancelled',
  'subscription.cancel_reverted',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Actions the database rejects without a reason of 10+ characters.
 *
 * Mirrors the `audit_reason_required` CHECK constraint in migration 0003 —
 * keeping it as a type means a missing reason is a compile error rather than a
 * runtime constraint violation.
 */
type ReasonRequiredAction =
  | 'impersonation.start'
  | 'data.export'
  | 'data.delete'
  | 'tenant.suspend';

interface BaseEntry {
  tenantId: string | null;
  actorUserId?: string | null;
  impersonatorUserId?: string | null;
  resourceType?: string;
  resourceId?: string;
  ipAddress?: string;
  userAgent?: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
}

/** `reason` is mandatory in the type for actions the database also requires it for. */
export type AuditEntry =
  | (BaseEntry & { action: ReasonRequiredAction; reason: string })
  | (BaseEntry & { action: Exclude<AuditAction, ReasonRequiredAction>; reason?: string });

/**
 * Records an audited action.
 *
 * Never throws. An audit write failing must not roll back the business
 * operation the user asked for — but it must be loud in the logs, because a
 * silently broken audit trail is worse than an obviously broken one.
 */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    const { error } = await serviceClient()
      .from('audit_logs')
      .insert({
        tenant_id: entry.tenantId,
        actor_user_id: entry.actorUserId ?? null,
        impersonator_user_id: entry.impersonatorUserId ?? null,
        action: entry.action,
        resource_type: entry.resourceType ?? null,
        resource_id: entry.resourceId ?? null,
        reason: entry.reason ?? null,
        ip_address: entry.ipAddress ?? null,
        user_agent: entry.userAgent ?? null,
        before_state: (entry.beforeState ?? null) as Json | null,
        after_state: (entry.afterState ?? null) as Json | null,
      });

    if (error) {
      console.error('[audit] write failed', {
        action: entry.action,
        tenantId: entry.tenantId,
        error: error.message,
      });
    }
  } catch (cause) {
    console.error('[audit] write threw', { action: entry.action, cause });
  }
}
